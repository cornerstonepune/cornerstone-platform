"""Work reach (supabase/migrations/20270521120000_work_reach.sql, ADR 0262): the test alert reaches only the caller's own devices and
only when Work is open to them; "It arrived" proves one's own device; the Reach read and the sheet's dry run are for whoever runs Staff;
the badge counts what waits on one person and leaks nothing of anyone else's. Rows are made up and rolled back."""

import datetime as dt
import os
import uuid

import psycopg.errors
import pytest

from engine.core import db
from engine.work import runner, sending
from tests import rows
from tests import ticket_rows as tr

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
REFUSED = psycopg.errors.RaiseException
KEY_P, KEY_A = "B" + "x" * 86, "a" * 22


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


def person(c, role, name="Placeholder Person"):
    return rows.a_person(c, f"reach-{role}-{uuid.uuid4().hex[:6]}@cornerstone.test", name=name, role=role)


def as_(c, who):
    rows.asking_as(c, who)


def one(c, query, args=()):
    return c.execute(query, args).fetchone()


def refused(c, query, args, words):
    c.execute("savepoint s")
    with pytest.raises(REFUSED, match=words):
        c.execute(query, args)
    c.execute("rollback to savepoint s")


def open_to_all(c):
    c.execute("update config set value = '{\"roles\": \"all\"}' where key = 'work.on'")


def device(c, who, name):
    t = one(c, "select tenant_id from staff where id = %s", (who["ask_as"],))["tenant_id"]
    c.execute(
        "insert into staff_push (tenant_id, staff_id, endpoint, p256dh, auth) values (%s, %s, %s, %s, %s)",
        (t, who["ask_as"], f"https://push.example.test/{name}", KEY_P, KEY_A),
    )
    return f"https://push.example.test/{name}"


# ---------------------------------------------------------------- proving a device


def mark_test_sent(c, endpoint, minutes_ago=0):
    """A test alert went to this device that long ago (what the engine's push_test_sent stamps)."""
    c.execute(
        "update staff_push set test_sent_at = now() - make_interval(mins => %s) where endpoint = %s",
        (minutes_ago, endpoint),
    )


def test_it_arrived_proves_only_the_callers_own_device(c):
    asha, ravi = person(c, "coordinator"), person(c, "coordinator")
    mine, his = (
        device(c, asha, "asha-" + uuid.uuid4().hex[:6]),
        device(c, ravi, "ravi-" + uuid.uuid4().hex[:6]),
    )
    as_(c, asha)
    assert one(c, "select count(*) as n from public.push_device(%s)", (mine,))["n"] == 1
    assert one(c, "select count(*) as n from public.push_device(%s)", (his,))["n"] == 0  # not hers: no row
    mark_test_sent(c, mine)
    mark_test_sent(c, his)
    assert one(c, "select public.push_confirm(%s) as ok", (his,))["ok"] is False
    assert one(c, "select public.push_confirm(%s) as ok", (mine,))["ok"] is True
    assert one(c, "select alert_ok_at from public.push_device(%s)", (mine,))["alert_ok_at"] is not None
    assert one(c, "select alert_ok_at from staff_push where endpoint = %s", (his,))["alert_ok_at"] is None


def test_it_arrived_counts_only_just_after_a_test_was_sent_to_that_device(c):
    asha = person(c, "coordinator")
    mine = device(c, asha, "late-" + uuid.uuid4().hex[:6])
    as_(c, asha)
    assert one(c, "select public.push_confirm(%s) as ok", (mine,))["ok"] is False  # no test was ever sent
    mark_test_sent(c, mine, minutes_ago=11)
    assert one(c, "select public.push_confirm(%s) as ok", (mine,))["ok"] is False  # the test is too old
    mark_test_sent(c, mine, minutes_ago=2)
    assert one(c, "select public.push_confirm(%s) as ok", (mine,))["ok"] is True
    assert (
        one(c, "select alert_ok_at from staff_push where endpoint = %s", (mine,))["alert_ok_at"] is not None
    )


def test_a_device_that_changes_hands_is_no_longer_proved(c):
    asha, ravi = person(c, "coordinator"), person(c, "coordinator")
    mine = device(c, asha, "swap-" + uuid.uuid4().hex[:6])
    as_(c, asha)
    mark_test_sent(c, mine)
    c.execute("select public.push_confirm(%s)", (mine,))
    as_(c, ravi)
    c.execute("select public.push_subscribe(%s, %s, %s)", (mine, KEY_P, KEY_A))
    assert one(c, "select alert_ok_at from staff_push where endpoint = %s", (mine,))["alert_ok_at"] is None
    # the same person saving it again keeps what was proved
    mark_test_sent(c, mine)
    c.execute("select public.push_confirm(%s)", (mine,))
    c.execute("select public.push_subscribe(%s, %s, %s)", (mine, KEY_P, KEY_A))
    assert (
        one(c, "select alert_ok_at from staff_push where endpoint = %s", (mine,))["alert_ok_at"] is not None
    )


# ---------------------------------------------------------------- the Reach read


def test_reach_is_for_whoever_runs_staff_and_holds_no_number(c):
    coordinator, educator = person(c, "coordinator"), person(c, "educator")
    device(c, educator, "reach-" + uuid.uuid4().hex[:6])
    as_(c, educator)
    assert c.execute("select * from public.staff_reach()").fetchall() == []
    as_(c, coordinator)
    got = {str(r["staff_id"]): r for r in c.execute("select * from public.staff_reach()").fetchall()}
    r = got[educator["ask_as"]]
    assert (r["phone_saved"], r["phone_ok"], r["devices"], r["confirmed"]) == (False, False, 1, False)
    assert set(r) == {"staff_id", "phone_saved", "phone_ok", "devices", "confirmed"}
    c.execute("select public.staff_phone_set(%s, '98765 43210')", (educator["ask_as"],))
    c.execute("update pii.staff set phone_ok_at = now() where staff_id = %s", (educator["ask_as"],))
    r = {str(r["staff_id"]): r for r in c.execute("select * from public.staff_reach()").fetchall()}[
        educator["ask_as"]
    ]
    assert (r["phone_saved"], r["phone_ok"]) == (True, True)


# ---------------------------------------------------------------- the sheet's dry run


def plan(c, *lines):
    got = c.execute(
        "select * from public.staff_numbers_plan(%s::jsonb)",
        (psycopg.types.json.Jsonb([{"name": n, "phone": p} for n, p in lines]),),
    ).fetchall()
    return {r["name"]: r for r in got}


def test_the_sheet_matches_by_name_and_saves_nothing(c):
    coordinator = person(c, "coordinator")
    tag = uuid.uuid4().hex[:5]
    asha = person(c, "educator", f"Asha Almond {tag}")
    person(c, "educator", f"Ravi Rowan {tag}")
    person(c, "educator", f"Ravi Kumar Rowan {tag}")
    old = person(c, "educator", f"Farah Fennel {tag}")
    person(c, "educator", f"Hari Hazel {tag}")
    c.execute("update pii.staff set phone = '+919123400002' where staff_id = %s", (old["ask_as"],))
    as_(c, coordinator)
    got = plan(
        c,
        (f"  asha   ALMOND {tag} ", "98765 43210"),  # case and spacing do not matter
        (f"Ravi Rowan {tag}", "9876543211"),  # exact beats the longer close name
        (f"Farah Fennel {tag}", "+91 91234 00003"),  # has a different number: a change
        (f"Nobody Here {tag}", "9876543212"),
        (f"Hari {tag}", "12345"),  # a close name, a bad number
    )
    a = got[f"asha   ALMOND {tag}"]
    assert (a["status"], a["how"], a["phone"], str(a["staff_id"])) == (
        "new",
        "exact",
        "+919876543210",
        asha["ask_as"],
    )
    assert got[f"Ravi Rowan {tag}"]["status"] == "new" and got[f"Ravi Rowan {tag}"]["how"] == "exact"
    f = got[f"Farah Fennel {tag}"]
    assert (f["status"], f["current_phone"], f["phone"]) == ("change", "+919123400002", "+919123400003")
    assert got[f"Nobody Here {tag}"]["status"] == "no_match"
    assert got[f"Hari {tag}"]["status"] == "bad_number" and got[f"Hari {tag}"]["how"] == "close"
    # nothing was saved
    assert one(c, "select phone from pii.staff where staff_id = %s", (asha["ask_as"],))["phone"] is None
    assert (
        one(c, "select phone from pii.staff where staff_id = %s", (old["ask_as"],))["phone"]
        == "+919123400002"
    )


def test_two_people_with_the_name_and_a_person_named_twice_are_left_out(c):
    coordinator = person(c, "coordinator")
    tag = uuid.uuid4().hex[:5]
    person(c, "educator", f"Meera Moss {tag} Rao")
    person(c, "educator", f"Meera Moss {tag} Iyer")
    solo = person(c, "educator", f"Zed Zinnia {tag}")
    c.execute("update pii.staff set phone = '+919123400002' where staff_id = %s", (solo["ask_as"],))
    as_(c, coordinator)
    got = plan(
        c,
        (f"Meera Moss {tag}", "9876543210"),
        (f"Zed Zinnia {tag}", "9876543211"),
        (f"zed zinnia {tag}", "9876543211"),
    )
    assert got[f"Meera Moss {tag}"]["status"] == "two_matches"
    assert got[f"Zed Zinnia {tag}"]["status"] == "twice" and got[f"zed zinnia {tag}"]["status"] == "twice"
    same = plan(c, (f"Zed Zinnia {tag}", "91234 00002"))
    assert same[f"Zed Zinnia {tag}"]["status"] == "same"


def test_only_whoever_runs_staff_may_plan_a_sheet(c):
    educator = person(c, "educator")
    as_(c, educator)
    refused(c, "select * from public.staff_numbers_plan('[]'::jsonb)", (), "Only whoever runs Staff")


# ---------------------------------------------------------------- the badge


def test_the_badge_counts_unread_chats_mentions_and_tasks_for_one_person_only(c):
    a, b = person(c, "coordinator"), person(c, "coordinator")
    as_(c, a)
    th = one(c, "select public.chat_direct(%s) as id", (b["ask_as"],))["id"]
    assert tuple(one(c, "select * from public.work_badge()").values()) == (0, 0, 0, 0)
    as_(c, b)
    c.execute("select public.chat_send(%s, 'Hello', '[]', '{}', 'k1')", (th,))
    c.execute("select public.chat_send(%s, 'Hello again', '[]', %s, 'k2')", (th, [a["ask_as"]]))
    c.execute(
        "select public.task_add('Late sheet', %s, %s, null, null, false, null)",
        (b["ask_as"], dt.date.today() - dt.timedelta(days=2)),
    )
    c.execute(
        "select public.task_add('Due later', %s, %s, null, null, false, null)",
        (b["ask_as"], dt.date.today() + dt.timedelta(days=9)),
    )
    # the sender sees no unread chat of their own, only their own late task
    mine = one(c, "select * from public.work_badge()")
    assert (mine["chats"], mine["mentions"], mine["tasks"], mine["total"]) == (0, 0, 1, 1)
    as_(c, a)
    got = one(c, "select * from public.work_badge()")
    assert (got["chats"], got["mentions"], got["tasks"], got["total"]) == (1, 1, 0, 2)
    c.execute("select public.chat_read(%s)", (th,))
    assert one(c, "select total from public.work_badge()")["total"] == 0


def test_a_class_chat_stops_counting_when_the_person_can_no_longer_read_it_and_a_muted_chat_counts_only_mentions(
    c,
):
    open_to_all(c)
    a, b = person(c, "coordinator"), person(c, "educator")
    klass = rows.a_class(c, "RC-1A", "G2")
    c.execute(
        "insert into staff_role_grant (tenant_id, staff_id, role_code, school_class_id, valid_from, granted_by)"
        " select tenant_id, id, 'cover_educator', %s, current_date, 'test' from staff where id = %s",
        (klass, b["ask_as"]),
    )
    as_(c, b)
    cls = one(c, "select public.chat_for('class', %s) as id", (klass,))["id"]
    c.execute("select public.chat_read(%s)", (cls,))
    as_(c, a)
    c.execute("select public.chat_send(%s, 'Bring the hall key', '[]', '{}', 'kc1')", (cls,))
    as_(c, b)
    assert one(c, "select chats from public.work_badge()")["chats"] == 1
    # the cover day is over: the class chat can no longer be read, so it counts for nothing and the number clears
    c.execute("update staff_role_grant set valid_to = current_date where staff_id = %s", (b["ask_as"],))
    assert one(c, "select chats from public.work_badge()")["chats"] == 0
    # a muted direct chat adds nothing but a mention of the person
    as_(c, a)
    th = one(c, "select public.chat_direct(%s) as id", (b["ask_as"],))["id"]
    c.execute("select public.chat_send(%s, 'Hello', '[]', '{}', 'kd1')", (th,))
    as_(c, b)
    assert one(c, "select chats from public.work_badge()")["chats"] == 1
    c.execute(
        "update chat_member set muted_until = now() + interval '8 hours' where thread_id = %s and staff_id = %s",
        (th, b["ask_as"]),
    )
    assert one(c, "select chats from public.work_badge()")["chats"] == 0
    as_(c, a)
    c.execute("select public.chat_send(%s, 'Please reply', '[]', %s, 'kd2')", (th, [b["ask_as"]]))
    as_(c, b)
    got = one(c, "select chats, mentions from public.work_badge()")
    assert (got["chats"], got["mentions"]) == (0, 1)


def test_no_badge_without_work_and_the_engine_door_is_not_the_websites(c):
    educator = person(c, "educator")
    as_(c, educator)
    assert c.execute("select * from public.work_badge()").fetchall() == []
    open_to_all(c)
    assert len(c.execute("select * from public.work_badge()").fetchall()) == 1
    for who in ("app_web", "app_engine"):
        ok = one(
            c,
            "select has_function_privilege(%s, 'public.work_badge_of(uuid, uuid)', 'execute') as ok",
            (who,),
        )["ok"]
        assert ok is (who == "app_engine")


# ---------------------------------------------------------------- the test alert and the badge in a push


class FakePush:
    configured = True

    def __init__(self, configured=True):
        self.configured = configured
        self.sent: list[tuple[str, dict]] = []

    def send(self, device, payload):
        self.sent.append((device["endpoint"], dict(payload)))
        return "sent"


@pytest.fixture
def school():
    with db.connect() as c:
        s = tr.a_ticket_school(c)
        t = s["tenant"]
        c.execute("delete from config where tenant_id = %s and key like 'work.%%'", (t,))
        c.execute(
            "insert into config (tenant_id, key, value, description)"
            " values (%s, 'work.on', '{\"roles\": [\"head\"]}'::jsonb, 'test')",
            (t,),
        )
        for who in ("teacher", "head"):
            c.execute(
                "insert into staff_push (tenant_id, staff_id, endpoint, p256dh, auth) values (%s, %s, %s, %s, %s)",
                (t, s["entry"][who], f"https://push.example.test/{s['slug']}/{who}", KEY_P, KEY_A),
            )
        s["push"] = FakePush()
        yield s
        c.rollback()


def ways_of(s, push=None):
    return sending.Ways(push or s["push"], None, None, None)


def test_a_test_alert_goes_only_to_the_callers_own_devices_with_the_badge(school):
    from engine.work import reach

    s, c = school, school["c"]
    day = runner.dt.date.today()
    eligible = runner.eligible(c, s["tenant"], day)
    got = reach.test_alert(c, s["tenant"], ways_of(s), uuid.UUID(s["entry"]["head"]), eligible)
    assert got == {"devices": 1, "sent": 1}
    stamped = c.execute(
        "select count(*) as n from staff_push where staff_id = %s and test_sent_at is not null",
        (s["entry"]["head"],),
    )
    assert stamped.fetchone()["n"] == 1  # "It arrived" may now prove the phone
    assert [e for e, _ in s["push"].sent] == [f"https://push.example.test/{s['slug']}/head"]
    body = s["push"].sent[0][1]
    assert body["tag"] == "work-test" and isinstance(body["badge"], int)
    assert "name" not in str(body).lower().replace("test alert", "")  # no name, no task words


def test_a_test_alert_is_refused_without_work_or_without_push(school):
    from engine.work import reach

    s, c = school, school["c"]
    eligible = runner.eligible(c, s["tenant"], runner.dt.date.today())
    with pytest.raises(reach.Refused) as no:
        reach.test_alert(
            c, s["tenant"], ways_of(s), uuid.UUID(s["entry"]["teacher"]), eligible
        )  # not a pilot role
    assert no.value.status == 403
    with pytest.raises(reach.Refused) as no:
        reach.test_alert(c, s["tenant"], ways_of(s, FakePush(False)), uuid.UUID(s["entry"]["head"]), eligible)
    assert no.value.status == 503
    assert s["push"].sent == []


def test_every_work_push_carries_the_number_for_the_app_icon(school):
    s, c = school, school["c"]
    c.execute(
        "insert into task (tenant_id, title, owner_id, due_on) values (%s, 'Print sheets', %s, current_date - 3)",
        (s["tenant"], s["entry"]["head"]),
    )
    devices = runner.devices_of(c, s["tenant"])
    sending.send_push(
        c, s["tenant"], ways_of(s), uuid.UUID(s["entry"]["head"]), devices, {"title": "t", "body": "b"}
    )
    assert s["push"].sent[-1][1]["badge"] == 1


def test_the_route_pushes_to_the_callers_devices_and_refuses_in_words(school, monkeypatch):
    from fastapi.testclient import TestClient

    from engine.api import deps
    from engine.api.app import app
    from engine.api.routes import work as route

    s, c = school, school["c"]
    monkeypatch.setenv("TENANT_SLUG", s["slug"])
    monkeypatch.setenv("ENGINE_KEY", "test-engine-key")
    monkeypatch.setattr(c, "commit", lambda: None)
    app.dependency_overrides[deps.get_conn] = lambda: c
    app.dependency_overrides[route.get_ways] = lambda: ways_of(s)
    key = {"X-Engine-Key": "test-engine-key"}
    try:
        with TestClient(app) as cl:
            ok = cl.post("/work/alerts/test", json={"actor": s["holders"]["head"]}, headers=key)
            assert ok.status_code == 200 and ok.json() == {"devices": 1, "sent": 1}
            no = cl.post("/work/alerts/test", json={"actor": s["holders"]["founder"]}, headers=key)
            assert no.status_code == 403 and no.json()["detail"] == "Work is not open to you."
            unknown = cl.post("/work/alerts/test", json={"actor": "nobody@example.test"}, headers=key)
            assert unknown.status_code == 403
            assert cl.post("/work/alerts/test", json={"actor": s["holders"]["head"]}).status_code in (
                401,
                403,
            )
    finally:
        app.dependency_overrides.pop(deps.get_conn, None)
        app.dependency_overrides.pop(route.get_ways, None)


def test_a_failing_count_never_aborts_the_runners_transaction(school):
    s, c = school, school["c"]
    c.execute(
        "create or replace function public.work_badge_of(p_tenant uuid, p_staff uuid) returns integer"
        " language plpgsql as $$ begin raise exception 'the count broke'; end $$"
    )
    assert sending._badge(c, s["tenant"], uuid.UUID(s["entry"]["head"])) == 0
    assert c.execute("select 1 as ok").fetchone()["ok"] == 1  # the connection's transaction is still usable
