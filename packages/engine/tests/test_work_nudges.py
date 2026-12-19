"""Work nudges (ADR 0260 item 8): who is told what, and when. The planning is pure, so these tests say exactly which minute
it is; the database tests check the runner records each step in `task.alerted` and sends nothing twice. Every name, address
and number is made up; nothing is sent anywhere (fakes)."""

import datetime as dt
import os
from types import SimpleNamespace

import pytest

from engine.core import db
from engine.work import nudges as n
from engine.work import runner, sending
from tests import ticket_rows as tr

ZONE = "Asia/Kolkata"
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
MON = dt.date(2027, 3, 1)


def at(h, m=0, day=MON):
    """A moment on the school's clock, as the engine sees it (UTC)."""
    return dt.datetime.combine(day, dt.time(h, m), IST).astimezone(dt.UTC)


A, B, C = "asha", "bina", "chetan"
ALL = {A, B, C}
ON = n.Notes(push=True, email=True, whatsapp=True)
PUSH_ONLY = n.Notes()
CONTACTS = {
    A: n.Contact("asha@example.test", "+919800000001", True),
    B: n.Contact("bina@example.test", "+919800000002", False),  # said no yet: the number is not to be used
    C: n.Contact(None, None, False),
}


def task(id, owner=A, **kw):
    return n.Task(id, kw.pop("title", f"Task {id}"), owner, **kw)


def go(tasks, *, now=None, notes=ON, school_day=True, sent=(), pushable=ALL, eligible=ALL, contacts=None):
    asked = []

    def who():
        asked.append(1)
        return contacts if contacts is not None else CONTACTS

    got = n.plan(
        tasks=tasks,
        eligible=eligible,
        pushable=pushable,
        notes=notes,
        now=now or at(11),
        zone=ZONE,
        school_day=school_day,
        morning_sent=set(sent),
        contacts=who,
    )
    return got, asked


def kinds(got):
    return [(a.kind, a.staff_id, a.via) for a in got]


# ---------------------------------------------------------------- urgent


def test_an_urgent_task_is_pushed_at_once():
    got, _ = go([task(1, urgent=True)], notes=PUSH_ONLY)
    assert kinds(got) == [("urgent_push", A, ("push",))]
    assert got[0].task_ids == (1,)


def test_a_task_that_is_not_urgent_is_not_pushed():
    assert go([task(1), task(2, owner=None)], notes=PUSH_ONLY)[0] == []


def test_the_fallback_waits_thirty_minutes_and_only_for_a_task_not_seen():
    pushed = {"push": at(11).isoformat()}
    unseen = task(1, urgent=True, alerted=pushed)
    assert go([unseen], now=at(11, 29))[0] == []
    assert kinds(go([unseen], now=at(11, 30))[0]) == [("urgent_fallback", A, ("whatsapp",))]
    seen = task(1, urgent=True, alerted=pushed, seen_at=at(11, 10))
    assert go([seen], now=at(12))[0] == []


def test_nothing_is_sent_twice():
    done = task(1, urgent=True, alerted={"push": at(11).isoformat(), "fallback": at(11, 31).isoformat()})
    assert go([done], now=at(14))[0] == []
    assert go([task(2, urgent=True, alerted={"push": at(11).isoformat()}, state="done")], now=at(14))[0] == []


def test_whatsapp_only_when_switched_on_and_the_number_is_confirmed():
    pushed = {"push": at(11).isoformat()}
    later = at(12)
    on_email = n.Notes(push=True, email=True, whatsapp=False)
    assert kinds(go([task(1, urgent=True, alerted=pushed)], now=later, notes=on_email)[0]) == [
        ("urgent_fallback", A, ("email",))
    ]
    # Bina has not said yes to WhatsApp: her number is not used, email is
    assert kinds(go([task(1, owner=B, urgent=True, alerted=pushed)], now=later)[0]) == [
        ("urgent_fallback", B, ("email",))
    ]
    # nobody to reach: the step is recorded with no way
    assert kinds(go([task(1, owner=C, urgent=True, alerted=pushed)], now=later)[0]) == [
        ("urgent_fallback", C, ())
    ]
    # both off: nothing is looked up, nothing is sent
    got, asked = go([task(1, urgent=True, alerted=pushed)], now=later, notes=PUSH_ONLY)
    assert kinds(got) == [("urgent_fallback", A, ())] and not asked


def test_a_person_work_is_not_open_to_is_left_alone():
    assert go([task(1, urgent=True)], eligible={B})[0] == []


def test_an_urgent_task_for_someone_with_no_device_still_starts_the_clock():
    got, _ = go([task(1, urgent=True)], pushable=set())
    assert kinds(got) == [("urgent_push", A, ())]


# ---------------------------------------------------------------- late


def test_a_late_task_is_pushed_once_the_morning_after_grouped_by_person():
    ts = [
        task(1, due_on=MON - dt.timedelta(days=1)),
        task(2, due_on=MON - dt.timedelta(days=2)),
        task(3, due_on=MON),
    ]
    got, _ = go(ts, now=at(7, 29), notes=PUSH_ONLY)
    assert got == []  # before the morning
    got, _ = go(ts, now=at(11), notes=PUSH_ONLY)  # after the note's morning, so the push stands alone
    late = [a for a in got if a.kind == "late_push"]
    assert [(a.staff_id, a.task_ids, a.via) for a in late] == [(A, (1, 2), ("push",))]
    again = [t for t in ts]
    again[0] = task(1, due_on=MON - dt.timedelta(days=1), alerted={"late": at(8).isoformat()})
    again[1] = task(2, due_on=MON - dt.timedelta(days=2), alerted={"late": at(8).isoformat()})
    assert [a for a in go(again, now=at(11), notes=PUSH_ONLY)[0] if a.kind == "late_push"] == []


def test_a_task_late_for_weeks_is_not_pushed_afresh_and_a_holiday_waits():
    old = task(1, due_on=MON - dt.timedelta(days=30))
    assert go([old], now=at(11), notes=PUSH_ONLY)[0] == []
    fresh = task(2, due_on=MON - dt.timedelta(days=1))
    assert go([fresh], now=at(11), notes=PUSH_ONLY, school_day=False)[0] == []


def test_someone_who_gets_the_morning_note_has_late_counted_there():
    late = task(1, due_on=MON - dt.timedelta(days=1))
    got, _ = go([late], now=at(7, 45), notes=PUSH_ONLY)
    assert kinds(got) == [("morning", A, ("push",)), ("late_push", A, ())]


# ---------------------------------------------------------------- the morning note


def test_the_morning_note_counts_and_names_the_top_five():
    ts = [
        task(1, title="Print forms", due_on=MON - dt.timedelta(days=2)),
        task(2, title="Book bus", due_on=MON),
        task(3, title="Call vendor", urgent=True, due_on=MON + dt.timedelta(days=3)),
        task(4, title="Plan trip"),
        task(5, title="Order chalk", due_on=MON + dt.timedelta(days=1)),
        task(6, title="Mark books", due_on=MON + dt.timedelta(days=9)),
        task(7, title="Done thing", state="done", due_on=MON),
    ]
    got, _ = go(ts, now=at(7, 30), notes=PUSH_ONLY)
    (a,) = [a for a in got if a.kind == "morning"]
    assert a.morning == n.Morning(
        late=1,
        today=1,
        urgent=1,
        titles=("Call vendor", "Print forms", "Book bus", "Order chalk", "Mark books"),
    )
    assert a.via == ("push",)


def test_one_note_a_day_a_person_and_never_on_a_day_the_school_is_shut():
    ts = [task(1, due_on=MON), task(2, owner=B, due_on=MON)]
    got, _ = go(ts, now=at(7, 30), notes=PUSH_ONLY, sent={A})
    assert [(a.kind, a.staff_id) for a in got] == [("morning", B)]
    assert go(ts, now=at(7, 29), notes=PUSH_ONLY)[0] == []  # not before 07:30
    assert go(ts, now=at(10, 0), notes=PUSH_ONLY)[0] == []  # and not once the morning is over
    assert go(ts, now=at(7, 30), notes=PUSH_ONLY, school_day=False)[0] == []


def test_the_note_goes_by_every_way_that_is_on_and_reaches_the_person():
    got, _ = go([task(1, due_on=MON)], now=at(7, 40))
    assert got[0].via == ("push", "whatsapp", "email")
    got, _ = go([task(1, owner=B, due_on=MON)], now=at(7, 40))
    assert got[0].via == ("push", "email")  # WhatsApp not confirmed
    got, _ = go(
        [task(1, due_on=MON)],
        now=at(7, 40),
        pushable=set(),
        notes=n.Notes(push=True, email=False, whatsapp=False),
    )
    assert got == []  # no device and no other way: nothing to send
    got, asked = go([task(1, due_on=MON)], now=at(7, 40), notes=PUSH_ONLY)
    assert got[0].via == ("push",) and not asked  # personal details are not even asked for


def test_the_ways_start_off_when_the_setting_is_missing_or_odd():
    assert n.Notes.of(None) == n.Notes(True, False, False)
    assert n.Notes.of({"push": True, "email": "yes", "whatsapp": 1}) == n.Notes(True, False, False)
    assert n.Notes.of({"push": False, "email": True, "whatsapp": True}) == n.Notes(False, True, True)


# ---------------------------------------------------------------- chat


def msg(id, author=A, thread="t1", mentions=(), **kw):
    return n.Message(id, thread, author, at(11), tuple(mentions), **kw)


def test_a_chat_message_goes_to_the_others_in_a_direct_chat_or_room_and_to_whoever_is_mentioned():
    threads = {
        "t1": n.Thread("t1", "direct", None, (A, B)),
        "t2": n.Thread("t2", "room", "Staff room", (A, B, C)),
        "t3": n.Thread("t3", "event", None, (A,)),
    }
    got = n.plan_chat(
        [msg(1), msg(2, thread="t2", mentions=[C]), msg(3, thread="t3", mentions=[B, A])], threads, ALL, ALL
    )
    assert [(x.staff_id, x.message_id, x.mentioned) for x in got] == [
        (B, 1, False),
        (B, 2, False),
        (C, 2, True),
        (B, 3, True),
    ]


def test_no_push_for_a_system_line_a_withdrawn_message_or_someone_without_a_device():
    threads = {"t1": n.Thread("t1", "direct", None, (A, B))}
    assert n.plan_chat([msg(1, kind="system"), msg(2, withdrawn=True)], threads, ALL, ALL) == []
    assert n.plan_chat([msg(3)], threads, ALL, {A}) == []
    assert n.plan_chat([msg(3)], threads, {A}, ALL) == []
    assert n.plan_chat([msg(3, thread="gone")], threads, ALL, ALL) == []


def test_a_message_mentioning_someone_twice_pushes_once():
    threads = {"t1": n.Thread("t1", "room", "Room", (A, B))}
    assert len(n.plan_chat([msg(1, mentions=[B, B])], threads, ALL, ALL)) == 1


# ---------------------------------------------------------------- words


def test_words_fill_known_fields_only_and_a_whatsapp_value_is_one_line():
    assert n.fill("{late} late: {titles} {nope}", {"late": 2, "titles": "a {x}"}) == "2 late: a {x} {nope}"
    assert n.one_line("a\n- b\n\n- c   d") == "a · - b · - c d"
    assert sending.whatsapp_to("+919800000001") == "919800000001"
    assert sending.whatsapp_to("+14155550100") is None


def test_the_link_is_the_sites_own():
    env = {"DESK_SIGN_IN_URL": "https://console.example.test/sign-in?x=1"}
    assert sending.site_url(env) == "https://console.example.test"
    assert (
        sending.site_url({**env, "TICKET_SITE_URL": "https://other.example.test/"})
        == "https://other.example.test"
    )
    assert sending.site_url({}) is None


# ---------------------------------------------------------------- the runner, on the database

needs_db = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")
KEY_P, KEY_A = "B" + "x" * 86, "a" * 22


class FakePush:
    configured = True

    def __init__(self):
        self.sent: list[tuple[str, dict]] = []

    def send(self, device, payload):
        self.sent.append((device["endpoint"], dict(payload)))
        return "sent"


class FakeMail:
    configured = True

    def __init__(self):
        self.sent = []

    def send_one(self, to, subject, text, html=None, attachment=None, reply_to=None):
        self.sent.append((to, subject, text))
        return None


class FakeMeta:
    configured = True
    Error = RuntimeError

    def __init__(self):
        self.sent = []

    def send_template(self, to, name, header, body=None, language="en"):
        self.sent.append((to, name, body, language))
        return "wamid.1"


@pytest.fixture
def school():
    with db.connect() as c:
        s = tr.a_ticket_school(c)
        t = s["tenant"]
        c.execute("delete from config where tenant_id = %s and key like 'work.%%'", (t,))
        for key, val in (
            ("work.notes", '{"push": true, "email": true, "whatsapp": true}'),
            ("work.on", '{"roles": "all"}'),
        ):
            c.execute(
                "insert into config (tenant_id, key, value, description) values (%s, %s, %s::jsonb, 'test')",
                (t, key, val),
            )
        c.execute(
            "insert into config (tenant_id, key, value, description)"
            " select %s, key, value, description from config where key = 'work.notes.words' and tenant_id = (select id from tenant where slug = %s)",
            (t, db.tenant_slug()),
        )
        for who in ("teacher", "head"):
            c.execute(
                "insert into staff_push (tenant_id, staff_id, endpoint, p256dh, auth) values (%s, %s, %s, %s, %s)",
                (t, s["entry"][who], f"https://push.example.test/{s['slug']}/{who}", KEY_P, KEY_A),
            )
        s["ways"] = SimpleNamespace(
            push=FakePush(), mail=FakeMail(), meta=FakeMeta(), site="https://console.example.test"
        )
        yield s
        c.rollback()


def new_task(s, who, title, **kw):
    cols = {"urgent": False, "due_on": None, **kw}
    return (
        s["c"]
        .execute(
            "insert into task (tenant_id, title, owner_id, urgent, due_on) values (%s, %s, %s, %s, %s) returning id",
            (s["tenant"], title, s["entry"][who], cols["urgent"], cols["due_on"]),
        )
        .fetchone()["id"]
    )


def alerted(s, task_id):
    return s["c"].execute("select alerted from task where id = %s", (task_id,)).fetchone()["alerted"]


@needs_db
def test_the_runner_pushes_an_urgent_task_records_it_and_falls_back_once(school):
    s = school
    c, t = s["c"], s["tenant"]
    c.execute(
        "update pii.staff set phone = '+919800000001', phone_ok_at = now() where staff_id = %s",
        (s["entry"]["teacher"],),
    )
    c.execute(
        "update pii.staff set email = 'teacher-nudge@example.test' where staff_id = %s",
        (s["entry"]["teacher"],),
    )
    tid = new_task(s, "teacher", "Fix the gate lock", urgent=True)
    now = at(11)
    assert runner.run(c, t, now, s["ways"], commit=False)["urgent_push"] == 1
    assert list(alerted(s, tid)) == ["push"]
    assert [p["url"] for _, p in s["ways"].push.sent] == [f"/work/tasks/{tid}"]
    assert s["ways"].push.sent[0][1]["body"] == "Fix the gate lock"

    runner.run(c, t, at(11, 10), s["ways"], commit=False)  # nothing new in ten minutes
    assert s["ways"].meta.sent == [] and len(s["ways"].push.sent) == 1

    assert runner.run(c, t, at(11, 31), s["ways"], commit=False)["fallback"] == 1
    got = alerted(s, tid)
    assert set(got) == {"push", "fallback", "fallback_via"} and got["fallback_via"] == "whatsapp"
    (to, name, body, lang) = s["ways"].meta.sent[0]
    assert (to, name, lang) == ("919800000001", "cs_work_urgent", "en")
    assert body == ["Fix the gate lock", f"https://console.example.test/work/tasks/{tid}"]

    runner.run(c, t, at(13), s["ways"], commit=False)  # nothing twice
    assert len(s["ways"].meta.sent) == 1 and s["ways"].mail.sent == [] and len(s["ways"].push.sent) == 1


@needs_db
def test_a_task_seen_in_time_gets_no_fallback_and_the_fallback_is_email_when_whatsapp_is_not_confirmed(
    school,
):
    s = school
    c, t = s["c"], s["tenant"]
    c.execute(
        "update pii.staff set email = 'head-nudge@example.test', phone = '+919800000002' where staff_id = %s",
        (s["entry"]["head"],),
    )
    seen = new_task(s, "teacher", "Seen in time", urgent=True)
    unseen = new_task(s, "head", "Not seen", urgent=True)
    runner.run(c, t, at(11), s["ways"], commit=False)
    c.execute("update task set seen_at = %s where id = %s", (at(11, 5), seen))
    runner.run(c, t, at(11, 40), s["ways"], commit=False)
    assert "fallback" not in alerted(s, seen)
    got = alerted(s, unseen)
    assert got["fallback_via"] == "email"
    assert [m[:2] for m in s["ways"].mail.sent] == [("head-nudge@example.test", "Urgent task: Not seen")]
    assert s["ways"].meta.sent == []


@needs_db
def test_the_runner_sends_nothing_by_whatsapp_or_email_while_they_are_off(school):
    s = school
    c, t = s["c"], s["tenant"]
    c.execute(
        'update config set value = \'{"push": true, "email": false, "whatsapp": false}\' where tenant_id = %s and key = \'work.notes\'',
        (t,),
    )
    tid = new_task(s, "teacher", "Urgent but quiet", urgent=True)
    runner.run(c, t, at(11), s["ways"], commit=False)
    runner.run(c, t, at(12), s["ways"], commit=False)
    assert alerted(s, tid)["fallback_via"] == "none"
    assert s["ways"].mail.sent == [] and s["ways"].meta.sent == []


@needs_db
def test_the_morning_note_goes_once_a_day_and_is_remembered_in_the_log(school):
    s = school
    c, t = s["c"], s["tenant"]
    day = dt.date(2027, 3, 2)  # a Tuesday
    new_task(s, "teacher", "Book bus", due_on=day)
    new_task(s, "teacher", "Print forms", due_on=day - dt.timedelta(days=1))
    c.execute(
        'update config set value = \'{"push": true, "email": false, "whatsapp": false}\' where tenant_id = %s and key = \'work.notes\'',
        (t,),
    )
    assert runner.run(c, t, at(7, 30, day), s["ways"], commit=False)["morning"] == 1
    (_, p) = s["ways"].push.sent[0]
    assert p["title"] == "Your day: 1 late, 1 due today, 0 urgent"
    assert p["url"] == "/my-day?show=onme"
    assert runner.run(c, t, at(7, 45, day), s["ways"], commit=False)["morning"] == 0
    log = c.execute(
        "select row_id, after from change_log where tenant_id = %s and table_name = 'work_note'", (t,)
    ).fetchall()
    assert [(r["row_id"], r["after"]["on_date"]) for r in log] == [(str(s["entry"]["teacher"]), "2027-03-02")]
    assert (
        runner.run(c, t, at(7, 30, dt.date(2027, 3, 3)), s["ways"], commit=False)["morning"] == 1
    )  # the next day, another note


@needs_db
def test_the_morning_note_by_email_and_whatsapp_when_switched_on(school):
    s = school
    c, t = s["c"], s["tenant"]
    c.execute(
        "update pii.staff set phone = '+919800000001', phone_ok_at = now(), email = 'teacher-note@example.test' where staff_id = %s",
        (s["entry"]["teacher"],),
    )
    new_task(s, "teacher", "Book bus", due_on=dt.date(2027, 3, 2))
    runner.run(c, t, at(7, 30, dt.date(2027, 3, 2)), s["ways"], commit=False)
    (to, name, body, _) = s["ways"].meta.sent[0]
    assert (to, name) == ("919800000001", "cs_work_morning")
    assert body == ["0", "1", "0", "Book bus", "https://console.example.test/my-day?show=onme"]
    assert s["ways"].mail.sent[0][0] == "teacher-note@example.test"
    assert "- Book bus" in s["ways"].mail.sent[0][2]


@needs_db
def test_a_late_task_is_pushed_once_and_a_holiday_morning_sends_nothing(school):
    s = school
    c, t = s["c"], s["tenant"]
    c.execute(
        'update config set value = \'{"push": true, "email": false, "whatsapp": false}\' where tenant_id = %s and key = \'work.notes\'',
        (t,),
    )
    tid = new_task(s, "head", "Overdue report", due_on=dt.date(2027, 2, 26))
    sat = dt.date(2027, 2, 27)
    assert runner.run(c, t, at(9, day=sat), s["ways"], commit=False) == {
        "urgent_push": 0,
        "fallback": 0,
        "late": 0,
        "morning": 0,
        "evening": 0,
        "asker_done": 0,
        "asker_late": 0,
    }
    got = runner.run(c, t, at(11), s["ways"], commit=False)  # Monday, after the note's hour
    assert got["late"] == 1 and list(alerted(s, tid)) == ["late"]
    assert runner.run(c, t, at(12), s["ways"], commit=False)["late"] == 0
    assert [p["title"] for _, p in s["ways"].push.sent] == ["A task is late"]


@needs_db
def test_a_step_is_not_recorded_on_a_task_given_to_someone_else_meanwhile(school):
    s = school
    c, t = s["c"], s["tenant"]
    tid = new_task(s, "teacher", "Handed on", urgent=True)
    c.execute("update task set owner_id = %s where id = %s", (s["entry"]["head"], tid))
    runner.record(c, t, tid, s["entry"]["teacher"], {"push": "x"}, False)
    assert alerted(s, tid) == {}


@needs_db
def test_chat_messages_are_pushed_once_and_the_first_run_only_sets_the_mark(school):
    s = school
    c, t = s["c"], s["tenant"]
    a, b = s["entry"]["teacher"], s["entry"]["head"]
    now = dt.datetime.now(dt.UTC)
    thread = c.execute(
        "insert into chat_thread (tenant_id, kind, title, made_by) values (%s, 'room', 'Staff room', %s) returning id",
        (t, a),
    ).fetchone()["id"]
    for who in (a, b):
        c.execute(
            "insert into chat_member (thread_id, staff_id, tenant_id) values (%s, %s, %s)", (thread, who, t)
        )
    assert runner.run_chat(c, t, now, s["ways"], commit=False) == 0  # the first run: the mark only
    c.execute(
        "insert into chat_message (tenant_id, thread_id, author_id, body) values (%s, %s, %s, 'hello')",
        (t, thread, a),
    )
    c.execute(
        "insert into chat_message (tenant_id, thread_id, author_id, kind, body) values (%s, %s, null, 'system', 'moved')",
        (t, thread),
    )
    later = now + dt.timedelta(minutes=1)
    assert runner.run_chat(c, t, later, s["ways"], commit=False) == 1
    (endpoint, p) = s["ways"].push.sent[0]
    assert (
        endpoint.endswith("/head")
        and p["title"] == "New message in Staff room"
        and p["url"] == f"/work/chat?t={thread}"
    )
    assert "hello" not in str(p)  # no words on a lock screen
    assert runner.run_chat(c, t, later + dt.timedelta(minutes=1), s["ways"], commit=False) == 0
