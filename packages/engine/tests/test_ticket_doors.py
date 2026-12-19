"""The tickets' tables and doors in the database (supabase/migrations/20270420090000_parent_tickets.sql, ADR 0233 items
1-3, 5-6, 10): seeded levels and types, a form opening and closing its ticket, who sees a ticket, the desk's two changes
and their rules, the engine's logged door to the emails, and what the website may not touch. Rows are made up and rolled
back."""

import datetime as dt
import os

import psycopg.errors
import pytest

from engine.core import db
from tests import parent_desk_rows as desk
from tests import ticket_rows as tr

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def school():
    with db.connect() as c:
        yield tr.a_ticket_school(c)
        c.rollback()


def a_chat_ticket(s, conversation=7001, label="class-k2-f", type_code=None, level=2) -> dict:
    return (
        s["c"]
        .execute(
            "insert into ticket (tenant_id, source, conversation, class_label, type_code, level, reply_due)"
            " values (%s, 'whatsapp', %s, %s, %s, %s, now() + interval '1 day') returning *",
            (s["tenant"], conversation, label, type_code, level),
        )
        .fetchone()
    )


def story(s, ticket):
    return s["c"].execute(
        "select kind, actor, note, step from ticket_event where ticket_id = %s order by at, created_at", (ticket,)
    ).fetchall()  # fmt: skip


# --- what a school starts with --------------------------------------------------------------------------------------------


def test_a_new_school_starts_with_the_four_levels_and_the_types_from_the_parent_notes(school):
    c, t = school["c"], school["tenant"]
    levels = {
        r["level"]: r for r in c.execute("select * from ticket_level where tenant_id = %s", (t,)).fetchall()
    }
    assert sorted(levels) == [1, 2, 3, 4]
    four = levels[4]
    assert (four["label"], four["reply_minutes"], four["clock"], four["owner_role"], four["escalate_roles"]) == (
        "Urgent", 60, "always", "head", ["founder"]
    )  # fmt: skip
    assert four["repeat_minutes"] == 30 and four["auto_close_days"] is None
    assert (levels[3]["reply_minutes"], levels[3]["owner_role"], levels[3]["escalate_roles"]) == (
        120,
        "coordinator",
        ["head"],
    )
    assert (levels[2]["reply_minutes"], levels[2]["owner_role"], levels[2]["repeat_minutes"]) == (
        600,
        None,
        240,
    )
    assert (levels[1]["escalate_roles"], levels[1]["repeat_minutes"], levels[1]["auto_close_days"]) == (
        [],
        None,
        3,
    )
    assert {r["clock"] for r in levels.values() if r["level"] < 4} == {"school"}
    types = {
        r["code"]: r["level"]
        for r in c.execute(
            "select code, level from ticket_type where tenant_id = %s and active", (t,)
        ).fetchall()
    }
    assert types == {  # ADR 0263: 18 types read from 5,446 parent conversations, the concern form, other
        "absence": 1, "pickup": 2, "health": 2, "food": 2, "belongings": 1,
        "fees": 2, "daycare": 2, "transport": 2, "uniform": 1, "admissions": 1,
        "events": 1, "photos": 1, "academics": 2,
        "meeting": 3, "upset": 3, "peer": 3, "injury": 4, "grievance": 4, "concern": 3, "other": 2,
    }  # fmt: skip


def test_the_seed_is_written_once_and_a_schools_edit_is_kept(school):
    c, t = school["c"], school["tenant"]
    c.execute("update ticket_level set reply_minutes = 45 where tenant_id = %s and level = 4", (t,))
    c.execute("select internal.ticket_seed(%s)", (t,))
    got = c.execute(
        "select reply_minutes from ticket_level where tenant_id = %s and level = 4", (t,)
    ).fetchone()
    assert got["reply_minutes"] == 45
    assert c.execute("select count(*) as n from ticket_type where tenant_id = %s", (t,)).fetchone()["n"] == 20


def test_the_two_settings_are_in_the_seed_file():
    import json

    seeded = {
        x["key"]: x["value"]
        for x in json.loads((db.REPO_ROOT / "supabase/seed/config.json").read_text())["config"]
    }
    assert seeded["tickets.default_level"] == 2
    assert seeded["tickets.school_hours"] == {"start": "08:00", "end": "18:00", "weekdays": [1, 2, 3, 4, 5]}


def test_the_tables_refuse_what_the_school_must_never_hold(school):
    c, t = school["c"], school["tenant"]
    for sql in (
        "insert into ticket_level (tenant_id, level, label, reply_minutes, clock) values (%s, 5, 'x', 10, 'school')",
        "insert into ticket_level (tenant_id, level, label, reply_minutes, clock) values (%s, 1, 'x', 10, 'school')",
        "update ticket_level set clock = 'weekly' where tenant_id = %s and level = 1",
        "update ticket_level set reply_minutes = 0 where tenant_id = %s and level = 1",
        "update ticket_level set owner_role = 'nobody' where tenant_id = %s and level = 1",
        "insert into ticket_type (tenant_id, code, group_label, label, level) values (%s, 'Bad Code', 'g', 'l', 2)",
        "insert into ticket_type (tenant_id, code, group_label, label, level) values (%s, 'fine', 'g', 'l', 9)",
    ):
        with pytest.raises(psycopg.Error), c.transaction():
            c.execute(sql, (t,))


def test_one_open_ticket_for_a_chat_and_a_story_that_is_never_edited(school):
    c, t = school["c"], school["tenant"]
    a = a_chat_ticket(school)
    with pytest.raises(psycopg.errors.UniqueViolation), c.transaction():
        a_chat_ticket(school)
    c.execute("update ticket set state = 'resolved', resolved_at = now() where id = %s", (a["id"],))
    a_chat_ticket(school)  # once the first is resolved, the chat may have another
    ev = c.execute(
        "insert into ticket_event (tenant_id, ticket_id, kind, actor) values (%s, %s, 'opened', 'engine') returning id",
        (t, a["id"]),
    ).fetchone()
    for sql in (
        "update ticket_event set actor = 'x' where id = %s",
        "delete from ticket_event where id = %s",
    ):
        with pytest.raises(psycopg.Error, match="append-only"), c.transaction():
            c.execute(sql, (ev["id"],))
    with pytest.raises(psycopg.Error), c.transaction():  # a level down says why; an escalation says its step
        c.execute(
            "insert into ticket_event (tenant_id, ticket_id, kind, actor) values (%s, %s, 'level_down', 'x')",
            (t, a["id"]),
        )
    with pytest.raises(psycopg.Error), c.transaction():
        c.execute(
            "insert into ticket_event (tenant_id, ticket_id, kind, actor) values (%s, %s, 'escalated', 'engine')",
            (t, a["id"]),
        )


def test_an_escalation_step_is_recorded_once_per_deadline(school):
    c, t = school["c"], school["tenant"]
    a = a_chat_ticket(school)
    sql = (
        "insert into ticket_event (tenant_id, ticket_id, kind, actor, step, due)"
        " values (%s, %s, 'escalated', 'engine', %s, %s)"
    )
    first, second = dt.datetime(2027, 3, 1, 10, tzinfo=dt.UTC), dt.datetime(2027, 3, 2, 10, tzinfo=dt.UTC)
    c.execute(sql, (t, a["id"], 1, first))
    c.execute(sql, (t, a["id"], 2, first))
    with pytest.raises(psycopg.errors.UniqueViolation), c.transaction():
        c.execute(sql, (t, a["id"], 1, first))
    c.execute(sql, (t, a["id"], 1, second))  # a new deadline after a reply starts again at step 1
    with pytest.raises(psycopg.Error), c.transaction():  # an escalation names its deadline
        c.execute(sql, (t, a["id"], 3, None))


# --- a form is a ticket ----------------------------------------------------------------------------------------------------


def test_a_form_opens_a_ticket_and_its_answer_replies_and_resolves_it(school):
    s, c = school, school["c"]
    absence = desk.file(
        s, s["a"]["parent"], "absence", s["a"]["child"], "Fever", (dt.date(2027, 3, 1), dt.date(2027, 3, 2))
    )
    t = c.execute("select * from ticket where request_id = %s", (absence,)).fetchone()
    assert (t["source"], t["conversation"], t["type_code"], t["level"], t["state"]) == (
        "form",
        None,
        "absence",
        1,
        "open",
    )
    assert t["class_label"] == "class-k2-f" and t["reply_due"] is None  # the engine's clock prices it
    assert [e["kind"] for e in story(s, t["id"])] == ["opened"]
    done = tr.as_staff(
        s, "office", "select pii.answer_parent_request(%s, 'We have noted it', 'Neha Made') as ok", (absence,)
    )
    assert done[0]["ok"] is True
    t = c.execute("select * from ticket where request_id = %s", (absence,)).fetchone()
    assert t["state"] == "resolved" and t["replied_at"] is not None and t["resolved_at"] == t["replied_at"]
    assert [(e["kind"], e["actor"]) for e in story(s, t["id"])] == [
        ("opened", "engine"), ("replied", "Neha Made"), ("resolved", "Neha Made")
    ]  # fmt: skip


def test_a_form_without_a_child_takes_the_parents_one_class_and_a_grievance_is_urgent(school):
    s, c = school, school["c"]
    concern = desk.file(s, s["a"]["parent"], "concern", None, "Homework is heavy")
    t = c.execute("select * from ticket where request_id = %s", (concern,)).fetchone()
    assert (t["type_code"], t["level"], t["class_label"]) == ("concern", 3, "class-k2-f")
    grievance = desk.file(s, s["b"]["parent"], "grievance", None, "A complaint")  # B's child is in no class
    g = c.execute("select * from ticket where request_id = %s", (grievance,)).fetchone()
    assert (g["type_code"], g["level"], g["class_label"]) == ("grievance", 4, None)


def test_a_form_of_a_kind_the_school_has_no_type_for_takes_the_default_level(school):
    s, c = school, school["c"]
    c.execute(
        "update ticket_type set active = false where tenant_id = %s and code = 'concern'", (s["tenant"],)
    )
    c.execute("delete from ticket_type where tenant_id = %s and code = 'concern'", (s["tenant"],))
    concern = desk.file(s, s["a"]["parent"], "concern", None, "Words")
    t = c.execute("select * from ticket where request_id = %s", (concern,)).fetchone()
    assert (t["type_code"], t["level"]) == (None, 2)


def test_an_answered_form_is_not_opened_or_closed_twice(school):
    s, c = school, school["c"]
    req = desk.file(s, s["a"]["parent"], "concern", None, "Words")
    tr.as_staff(s, "office", "select pii.answer_parent_request(%s, 'Done', 'Neha Made')", (req,))
    again = tr.as_staff(
        s, "office", "select pii.answer_parent_request(%s, 'Again', 'Neha Made') as ok", (req,)
    )
    assert again[0]["ok"] is False
    t = c.execute("select id from ticket where request_id = %s", (req,)).fetchone()
    assert [e["kind"] for e in story(s, t["id"])] == ["opened", "replied", "resolved"]


# --- who sees a ticket ------------------------------------------------------------------------------------------------------


def test_an_educator_sees_the_tickets_of_the_class_they_teach_and_a_reader_sees_every_class(school):
    s = school
    k2f = a_chat_ticket(s, 7001, "class-k2-f")
    k2g = a_chat_ticket(s, 7002, "class-k2-g")
    office = a_chat_ticket(s, 7003, None)
    ids = lambda who: {r["id"] for r in tr.as_staff(s, who, "select id from public.my_tickets()")}  # noqa: E731
    assert ids("teacher") == {k2f["id"]}
    assert ids("teacher2") == {k2g["id"]}
    assert ids("office") == {
        k2f["id"],
        k2g["id"],
        office["id"],
    }  # the coordinator reads every class and the office's
    assert ids("head") == ids(
        "office"
    )  # the head is a desk reader too (desk_reader: coordinator, head, founder)
    assert ids("founder") == ids("office")  # founders have the whole desk (ADR 0233 item 16)
    tr.as_staff(
        s, "founder", "select public.ticket_set_level(%s, 4, 'Akanksha (founder)', null)", (k2g["id"],)
    )
    assert (
        tr.as_staff(s, "founder", "select level from public.my_tickets() where id = %s", (k2g["id"],))[0][
            "level"
        ]
        == 4
    )


def test_my_tickets_says_level_type_and_whether_it_is_late(school):
    s, c = school, school["c"]
    a_chat_ticket(s, 7001, "class-k2-f", "academics", 3)
    c.execute("update ticket set reply_due = now() - interval '5 minutes'")
    row = tr.as_staff(s, "teacher", "select * from public.my_tickets()")[0]
    assert (row["type_label"], row["level"], row["level_label"], row["owner_role"], row["late"]) == (
        "Homework and progress", 3, "High", "coordinator", True
    )  # fmt: skip
    c.execute("update ticket set replied_at = now()")
    assert tr.as_staff(s, "teacher", "select late from public.my_tickets()")[0]["late"] is False
    c.execute("update ticket set replied_at = null, reply_due = null")
    assert (
        tr.as_staff(s, "teacher", "select late from public.my_tickets()")[0]["late"] is False
    )  # not priced yet: not late


def test_my_tickets_keeps_resolved_ones_for_thirty_days_and_can_narrow(school):
    s, c = school, school["c"]
    a = a_chat_ticket(s, 7001)
    old = a_chat_ticket(s, 7002)
    open_ = a_chat_ticket(s, 7003)
    c.execute(
        "update ticket set state = 'resolved', resolved_at = now() - interval '2 days' where id = %s",
        (a["id"],),
    )
    c.execute(
        "update ticket set state = 'resolved', resolved_at = now() - interval '31 days' where id = %s",
        (old["id"],),
    )
    both = {r["id"] for r in tr.as_staff(s, "teacher", "select id from public.my_tickets()")}
    assert both == {a["id"], open_["id"]}
    only = tr.as_staff(s, "teacher", "select id from public.my_tickets('resolved')")
    assert [r["id"] for r in only] == [a["id"]]
    assert [r["id"] for r in tr.as_staff(s, "teacher", "select id from public.my_tickets('open')")] == [
        open_["id"]
    ]


def test_the_story_is_shown_only_to_who_may_see_the_ticket(school):
    s = school
    a = a_chat_ticket(s, 7001, "class-k2-f")
    s["c"].execute(
        "insert into ticket_event (tenant_id, ticket_id, kind, actor) values (%s, %s, 'opened', 'engine')",
        (s["tenant"], a["id"]),
    )
    mine = tr.as_staff(s, "teacher", "select kind, actor from public.ticket_story(%s)", (a["id"],))
    assert [(r["kind"], r["actor"]) for r in mine] == [("opened", "engine")]
    assert tr.as_staff(s, "teacher2", "select * from public.ticket_story(%s)", (a["id"],)) == []
    assert len(tr.as_staff(s, "office", "select * from public.ticket_story(%s)", (a["id"],))) == 1


def test_a_member_of_staff_without_the_tickets_right_sees_and_changes_nothing(school):
    s = school
    a = a_chat_ticket(s, 7001)
    who = s["office_only"]
    assert tr.as_staff(s, None, "select * from public.my_tickets()", entry=who) == []
    assert tr.as_staff(s, None, "select * from public.ticket_story(%s)", (a["id"],), entry=who) == []
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        tr.as_staff(s, None, "select public.ticket_set_level(%s, 4, 'X', null)", (a["id"],), entry=who)


def test_the_website_cannot_write_a_ticket_or_its_story_and_the_engine_cannot_change_a_story(school):
    s = school
    for sql in (
        "insert into ticket_event (tenant_id, ticket_id, kind, actor) values (public.my_tenant(), gen_random_uuid(), 'opened', 'x')",
        "update ticket set level = 4",
        "delete from ticket",
    ):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            tr.as_staff(s, "office", sql)
    c = s["c"]

    def can(role, priv, table):
        return c.execute("select has_table_privilege(%s, %s, %s) as ok", (role, table, priv)).fetchone()["ok"]

    assert can("app_engine", "insert", "ticket_event") and not can("app_engine", "update", "ticket_event")
    assert not can("app_engine", "delete", "ticket_event") and can("app_engine", "update", "ticket")
    assert not can("app_engine", "delete", "ticket") and not can("app_web", "insert", "ticket")
    assert can("app_web", "update", "ticket_level") and can("app_web", "insert", "ticket_type")
    assert not can("anon", "select", "ticket") and not can("authenticated", "select", "ticket_event")
    assert not can("app_web", "insert", "ticket_event") and not can("app_web", "update", "ticket")


def test_the_setup_page_can_change_a_levels_minutes(school):
    s = school
    tr.as_staff(
        s,
        "office",
        "update ticket_level set reply_minutes = 90 where level = 3 and tenant_id = public.my_tenant()",
    )
    got = (
        s["c"]
        .execute("select reply_minutes from ticket_level where tenant_id = %s and level = 3", (s["tenant"],))
        .fetchone()
    )
    assert got["reply_minutes"] == 90


# --- the desk's two changes --------------------------------------------------------------------------------------------------


def set_level(s, who, ticket, level, note=None, actor="Asha Made"):
    return tr.as_staff(
        s, who, "select public.ticket_set_level(%s, %s, %s, %s) as level", (ticket, level, actor, note)
    )[0]["level"]


def set_type(s, who, ticket, code, actor="Asha Made"):
    return tr.as_staff(s, who, "select public.ticket_set_type(%s, %s, %s) as level", (ticket, code, actor))[
        0
    ]["level"]


def test_raising_a_level_needs_no_reason_and_lowering_one_does(school):
    s = school
    a = a_chat_ticket(s, 7001, level=2)
    assert set_level(s, "teacher", a["id"], 4) == 4
    row = s["c"].execute("select level, reply_due from ticket where id = %s", (a["id"],)).fetchone()
    assert row["level"] == 4 and row["reply_due"] is None  # the engine's clock prices it again
    for note in (None, "", "   "):
        with pytest.raises(psycopg.Error, match="say why the level goes down"):
            set_level(s, "teacher", a["id"], 3, note)
    assert s["c"].execute("select level from ticket where id = %s", (a["id"],)).fetchone()["level"] == 4
    assert set_level(s, "teacher", a["id"], 3, "It was the bus, sorted") == 3
    assert [(e["kind"], e["actor"], e["note"]) for e in story(s, a["id"])] == [
        ("level_up", "Asha Made", None), ("level_down", "Asha Made", "It was the bus, sorted")
    ]  # fmt: skip


def test_setting_the_same_level_changes_nothing_and_a_replied_ticket_keeps_its_deadline(school):
    s, c = school, school["c"]
    a = a_chat_ticket(s, 7001, level=2)
    assert set_level(s, "teacher", a["id"], 2) == 2 and story(s, a["id"]) == []
    c.execute("update ticket set replied_at = now() where id = %s", (a["id"],))
    set_level(s, "teacher", a["id"], 3)
    assert (
        c.execute("select reply_due from ticket where id = %s", (a["id"],)).fetchone()["reply_due"]
        is not None
    )


def test_a_level_is_one_to_four_and_the_actor_is_named(school):
    s = school
    a = a_chat_ticket(s, 7001)
    for bad in (0, 5, None):
        with pytest.raises(psycopg.Error, match="1 to 4"):
            set_level(s, "teacher", a["id"], bad)
    for actor in ("", "  ", None):
        with pytest.raises(psycopg.Error, match="say who"):
            set_level(s, "teacher", a["id"], 3, actor=actor)
    assert story(s, a["id"]) == []


def test_an_educator_of_another_class_cannot_change_a_ticket_and_a_closed_one_is_left(school):
    s, c = school, school["c"]
    a = a_chat_ticket(s, 7001, "class-k2-f")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        set_level(s, "teacher2", a["id"], 4)
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        set_type(s, "teacher2", a["id"], "grievance")
    assert c.execute("select level from ticket where id = %s", (a["id"],)).fetchone()["level"] == 2
    c.execute("update ticket set state = 'resolved', resolved_at = now() where id = %s", (a["id"],))
    with pytest.raises(psycopg.Error, match="is closed"):
        set_level(s, "teacher", a["id"], 4)
    with pytest.raises(psycopg.Error, match="is closed"):
        set_type(s, "teacher", a["id"], "grievance")
    assert story(s, a["id"]) == []


def test_a_coordinator_changes_a_ticket_of_any_class(school):
    s = school
    a = a_chat_ticket(s, 7002, "class-k2-g")
    assert set_level(s, "office", a["id"], 3, actor="Neha Made") == 3


def test_a_type_sets_the_level_only_when_it_is_higher(school):
    s, c = school, school["c"]
    a = a_chat_ticket(s, 7001, level=2)
    assert set_type(s, "teacher", a["id"], "academics") == 2  # level 2 stays
    assert set_type(s, "teacher", a["id"], "grievance") == 4  # urgent: raised
    assert set_type(s, "teacher", a["id"], "events") == 4  # a level never drops by itself
    row = c.execute("select type_code, level, reply_due from ticket where id = %s", (a["id"],)).fetchone()
    assert (row["type_code"], row["level"], row["reply_due"]) == ("events", 4, None)
    assert [(e["kind"], e["note"]) for e in story(s, a["id"])] == [
        ("typed", "academics"), ("typed", "grievance"), ("level_up", "type grievance"), ("typed", "events")
    ]  # fmt: skip
    assert (
        set_type(s, "teacher", a["id"], "events") == 4 and len(story(s, a["id"])) == 4
    )  # same type: nothing


def test_a_type_must_exist_and_be_active(school):
    s, c = school, school["c"]
    a = a_chat_ticket(s, 7001)
    with pytest.raises(psycopg.Error, match="not a type"):
        set_type(s, "teacher", a["id"], "nonsense")
    c.execute(
        "update ticket_type set active = false where tenant_id = %s and code = 'academics'", (s["tenant"],)
    )
    with pytest.raises(psycopg.Error, match="not a type"):
        set_type(s, "teacher", a["id"], "academics")
    with pytest.raises(psycopg.Error, match="say who"):
        set_type(s, "teacher", a["id"], "events", actor=" ")
    assert story(s, a["id"]) == []


# --- the engine's door to the emails -----------------------------------------------------------------------------------------


def test_the_alert_door_gives_the_emails_of_who_holds_the_roles_today_and_logs_each_read(school):
    s, c, t = school, school["c"], school["tenant"]
    log = lambda: c.execute(  # noqa: E731
        "select count(*) as n from access_log where tenant_id = %s and actor = 'ticket alert'", (t,)
    ).fetchone()["n"]
    got = c.execute("select email from pii.ticket_alert_emails(%s, %s)", (t, ["head", "founder"])).fetchall()
    assert [r["email"] for r in got] == sorted([s["holders"]["head"], s["holders"]["founder"]])
    assert log() == 2
    just = c.execute("select email from pii.ticket_alert_emails(%s, %s)", (t, ["head", "head"])).fetchall()
    assert [r["email"] for r in just] == [s["holders"]["head"]] and log() == 3
    assert c.execute("select * from pii.ticket_alert_emails(%s, %s)", (t, ["no_such_role"])).fetchall() == []
    assert c.execute("select * from pii.ticket_alert_emails(%s, %s)", (t, [])).fetchall() == []
    assert c.execute("select * from pii.ticket_alert_emails(%s, null)", (t,)).fetchall() == []
    assert log() == 3  # nobody read, nothing logged
    names = c.execute(
        "select count(*) as n from access_log where actor = 'ticket alert' and child_id is not null"
    ).fetchone()
    assert names["n"] == 0  # a staff read names no child


def test_a_role_that_ended_a_person_who_left_and_another_school_are_not_told(school):
    s, c, t = school, school["c"], school["tenant"]
    head = s["entry"]["head"]
    c.execute(
        "update staff_role_grant set valid_to = current_date - 1 where staff_id = %s and role_code = 'head'",
        (head,),
    )
    assert c.execute("select * from pii.ticket_alert_emails(%s, %s)", (t, ["head"])).fetchall() == []
    c.execute("update staff set active = false where id = %s", (s["entry"]["founder"],))
    assert c.execute("select * from pii.ticket_alert_emails(%s, %s)", (t, ["founder"])).fetchall() == []
    other = desk.a_desk_school(c)
    assert (
        c.execute(
            "select * from pii.ticket_alert_emails(%s, %s)", (other["tenant"], ["head", "founder"])
        ).fetchall()
        == []
    )


def test_only_the_engine_may_call_the_alert_door(school):
    c = school["c"]
    can = lambda role: c.execute(  # noqa: E731
        "select has_function_privilege(%s, 'pii.ticket_alert_emails(uuid, text[])', 'execute') as ok", (role,)
    ).fetchone()["ok"]
    assert can("app_engine") and not can("app_web") and not can("anon")


# --- the level a story line leaves, and the school's edits kept ----------------------------------------------------------------


def levels(s, ticket):
    return [
        (e["kind"], e["level"])
        for e in s["c"]
        .execute(
            "select kind, level from ticket_event where ticket_id = %s order by at, created_at, id", (ticket,)
        )
        .fetchall()
    ]


def test_every_level_move_in_the_story_says_the_level_it_went_to(school):
    s = school
    a = a_chat_ticket(s, 7001, level=2)
    set_type(s, "teacher", a["id"], "academics")  # same level: a typed line that moved nothing
    set_level(s, "teacher", a["id"], 3)
    set_type(s, "teacher", a["id"], "grievance")  # raised to 4
    set_level(s, "teacher", a["id"], 2, "It was a mistake")
    assert levels(s, a["id"]) == [
        ("typed", None), ("level_up", 3), ("typed", 4), ("level_up", 4), ("level_down", 2)
    ]  # fmt: skip
    shown = tr.as_staff(s, "teacher", "select kind, level from public.ticket_story(%s)", (a["id"],))
    assert [(r["kind"], r["level"]) for r in shown][-1] == ("level_down", 2)


def test_a_form_opens_at_its_types_level_in_the_story(school):
    s, c = school, school["c"]
    req = desk.file(s, s["a"]["parent"], "grievance", None, "A complaint")
    t = c.execute("select id from ticket where request_id = %s", (req,)).fetchone()
    assert levels(s, t["id"]) == [("opened", 4)]


def test_an_edit_in_setup_lands_in_the_change_log_with_who_and_why(school):
    s, c = school, school["c"]
    staff = s["entry"]["office"]
    with c.transaction():
        c.execute("set local role app_web")
        c.execute("select set_config('app.staff_id', %s, true)", (staff,))
        c.execute("select set_config('app.changed_by', %s, true)", (f"staff:{staff}",))
        c.execute("select set_config('app.change_reason', 'Parents asked for a quicker answer', true)")
        c.execute(
            "update ticket_level set reply_minutes = 480 where level = 2 and tenant_id = public.my_tenant()"
        )
        c.execute(
            "insert into ticket_type (tenant_id, code, group_label, label, level, ord)"
            " values (public.my_tenant(), 'library', 'Child', 'Library', 1, 8)"
        )
    row = c.execute(
        "select * from change_log where tenant_id = %s and table_name = 'ticket_level' and op = 'update'",
        (s["tenant"],),
    ).fetchone()
    assert (row["row_id"], row["op"], row["before"], row["after"]) == (
        "2", "update", {"reply_minutes": 600}, {"reply_minutes": 480}
    )  # fmt: skip
    assert row["reason"] == "Parents asked for a quicker answer" and str(row["staff_id"]) == str(staff)
    new = c.execute(
        "select op, row_id from change_log where tenant_id = %s and table_name = 'ticket_type' and row_id = 'library'",
        (s["tenant"],),
    ).fetchall()
    assert [(r["op"], r["row_id"]) for r in new] == [("insert", "library")]


def test_erasing_a_form_keeps_its_ticket_and_story_without_the_link(school):
    s, c = school, school["c"]
    req = desk.file(s, s["a"]["parent"], "concern", s["a"]["child"], "A made-up worry")
    t = c.execute("select id from ticket where request_id = %s", (req,)).fetchone()["id"]
    c.execute("delete from pii.parent_request where id = %s", (req,))
    row = c.execute("select source, request_id from ticket where id = %s", (t,)).fetchone()
    assert (row["source"], row["request_id"]) == ("form", None)
    assert c.execute("select count(*) as n from ticket_event where ticket_id = %s", (t,)).fetchone()["n"] >= 1
