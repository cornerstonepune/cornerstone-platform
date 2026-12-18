"""Work in the database (supabase/migrations/20270510090000_work.sql, ADR 0260): the pilot switch, a playbook turned into
an event's tasks, who may change a task, Done refusing a must-send document left unticked, urgent kept to who runs the
event, staff chat kept to who may read it, a chat message made into a task, and staff WhatsApp numbers. Rows are made up
and rolled back."""

import datetime as dt
import os
import uuid

import psycopg.errors
import pytest
from psycopg.types.json import Jsonb

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

PDF = b"%PDF-1.4\n% a made-up evaluation sheet\n%%EOF\n"
REFUSED = psycopg.errors.RaiseException


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


def person(c, role, name="Placeholder Person"):
    return rows.a_person(c, f"work-{role}-{uuid.uuid4().hex[:6]}@cornerstone.test", name=name, role=role)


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


def a_task(c, title="Print the evaluation sheets", owner=None, event=None, urgent=False):
    return one(
        c,
        "select public.task_add(%s, %s, %s, null, %s, %s, null) as id",
        (title, owner and owner["ask_as"], dt.date.today() + dt.timedelta(days=3), event, urgent),
    )["id"]


def test_work_opens_only_to_the_pilot_roles_until_it_is_switched_to_all(c):
    coordinator, educator = person(c, "coordinator"), person(c, "educator")
    as_(c, coordinator)
    assert one(c, "select internal.work_me() as me")["me"] is not None
    as_(c, educator)
    assert one(c, "select internal.work_me() as me")["me"] is None
    assert c.execute("select * from public.tasks_list('mine', null)").fetchall() == []
    refused(c, "select public.task_add('x', null, null, null, null, false, null)", (), "not open to you")
    open_to_all(c)
    assert str(one(c, "select internal.work_me() as me")["me"]) == educator["ask_as"]


def test_a_playbook_becomes_an_events_tasks_with_its_instructions_and_dates(c):
    coordinator = person(c, "coordinator", "Asha Almond")
    as_(c, coordinator)
    pb = one(
        c,
        "select public.playbook_save(null, 'Learning Showcase', 'event', 'How we run it', %s) as id",
        (coordinator["ask_as"],),
    )["id"]
    for ord_, title, days in ((1, "Send the evaluation sheet and first-pager", 14), (2, "Book the hall", 7)):
        c.execute(
            "select public.playbook_step_save(null, %s, %s, %s, 'coordinator', %s, 'Use last year''s sheet',"
            " array['Print two spares'], array['Do not change the rubric'], '[]')",
            (pb, ord_, title, days),
        )
    sunday = dt.date(2027, 1, 24)  # the hall step falls 7 days before: a Sunday, so the Saturday before
    assert sunday.isoweekday() == 7
    ev = one(
        c,
        "select public.event_make('January showcase', %s, %s, %s, null, '[]') as id",
        (sunday + dt.timedelta(days=7), coordinator["ask_as"], pb),
    )["id"]
    got = c.execute(
        "select title, due_on, how from task where event_id = %s order by due_on", (ev,)
    ).fetchall()
    assert [g["title"] for g in got] == ["Send the evaluation sheet and first-pager", "Book the hall"]
    assert got[1]["due_on"] == sunday - dt.timedelta(days=1)
    assert (
        got[0]["how"]["donts"] == ["Do not change the rubric"]
        and got[0]["how"]["playbook"] == "Learning Showcase"
    )
    # the playbook changes later: the task keeps what it was given
    c.execute("update playbook_step set instructions = 'Something else' where playbook_id = %s", (pb,))
    assert (
        one(c, "select how from task where id = (select id from task where event_id = %s limit 1)", (ev,))[
            "how"
        ]["instructions"]
        == "Use last year's sheet"
    )


def test_a_new_event_date_moves_every_task_not_done(c):
    coordinator = person(c, "coordinator")
    as_(c, coordinator)
    ev = one(
        c,
        "select public.event_make('Mini event', '2027-01-20', %s, null, null, '[]') as id",
        (coordinator["ask_as"],),
    )["id"]
    t1, t2 = a_task(c, "One", coordinator, ev), a_task(c, "Two", coordinator, ev)
    c.execute("select public.task_done(%s, '{}', null)", (t2,))
    before = {
        r["id"]: r["due_on"] for r in c.execute("select id, due_on from task where event_id = %s", (ev,))
    }
    c.execute("select public.event_set(%s, null, '2027-01-27', null, null)", (ev,))
    after = {
        r["id"]: r["due_on"] for r in c.execute("select id, due_on from task where event_id = %s", (ev,))
    }
    assert after[t1] == before[t1] + dt.timedelta(days=7) and after[t2] == before[t2]


def test_the_owner_moves_their_task_but_only_who_asked_may_give_it_away(c):
    coordinator, educator, other = person(c, "coordinator"), person(c, "educator"), person(c, "educator")
    open_to_all(c)
    as_(c, coordinator)
    t = a_task(c, owner=educator)
    as_(c, educator)
    c.execute("select public.task_set(%s, %s)", (t, Jsonb({"state": "doing"})))
    refused(c, "select public.task_set(%s, %s)", (t, Jsonb({"owner_id": other["ask_as"]})), "only who asked")
    refused(c, "select public.task_set(%s, %s)", (t, Jsonb({"state": "done"})), "use Done")
    as_(c, other)
    refused(c, "select public.task_set(%s, %s)", (t, Jsonb({"state": "doing"})), "not found")
    assert t not in {r["id"] for r in c.execute("select id from public.tasks_list('mine', null)")}


def test_only_who_runs_events_marks_a_task_urgent(c):
    coordinator, educator = person(c, "coordinator"), person(c, "educator")
    open_to_all(c)
    as_(c, educator)
    refused(
        c, "select public.task_add('x', %s, null, null, null, true, null)", (coordinator["ask_as"],), "urgent"
    )
    as_(c, coordinator)
    assert one(c, "select urgent from task where id = %s", (a_task(c, owner=educator, urgent=True),))[
        "urgent"
    ]


def test_done_refuses_a_must_send_document_left_unticked_unless_a_reason_is_given(c):
    coordinator, educator = person(c, "coordinator"), person(c, "educator")
    open_to_all(c)
    as_(c, coordinator)
    doc = one(
        c,
        "select public.document_add('Evaluation sheet', 'Events', null, null, '{}', 'sheet.pdf',"
        " 'application/pdf', %s) as id",
        (PDF,),
    )["id"]
    pb = one(
        c, "select public.playbook_save(null, 'Showcase', 'event', null, %s) as id", (coordinator["ask_as"],)
    )["id"]
    c.execute(
        "select public.playbook_step_save(null, %s, 1, 'Send the sheet', 'educator', 10, null, '{}', '{}', %s)",
        (pb, Jsonb([{"document_id": str(doc), "need": "must_send"}])),
    )
    step = one(c, "select id from playbook_step where playbook_id = %s", (pb,))["id"]
    ev = one(
        c,
        "select public.event_make('Showcase', '2027-01-30', %s, %s, null, %s) as id",
        (coordinator["ask_as"], pb, Jsonb([{"step_id": str(step), "owner_id": educator["ask_as"]}])),
    )["id"]
    t = one(c, "select id, docs from task where event_id = %s", (ev,))
    assert t["docs"][0]["title"] == "Evaluation sheet"
    # the select bar's Done leaves it for its own Done
    assert one(c, "select public.tasks_bulk(%s, %s) as n", ([t["id"]], Jsonb({"done": True})))["n"] == 0
    as_(c, educator)
    refused(c, "select public.task_done(%s, '{}', null)", (t["id"],), "tick each document")
    c.execute("select public.task_done(%s, %s, null)", (t["id"], [doc]))
    assert one(c, "select state, sent_docs from task where id = %s", (t["id"],)) == {
        "state": "done",
        "sent_docs": [doc],
    }


def test_a_direct_chat_is_read_only_by_the_two_and_a_message_becomes_a_task(c):
    coordinator, educator, other = person(c, "coordinator"), person(c, "educator"), person(c, "educator")
    open_to_all(c)
    as_(c, coordinator)
    th = one(c, "select public.chat_direct(%s) as id", (educator["ask_as"],))["id"]
    m = one(c, "select public.chat_send(%s, 'Neev campus walk by next week', '[]', '{}', 'k1') as id", (th,))[
        "id"
    ]
    # the same press twice is one message
    assert (
        one(c, "select public.chat_send(%s, 'Neev campus walk by next week', '[]', '{}', 'k1') as id", (th,))[
            "id"
        ]
        == m
    )
    t = one(
        c,
        "select public.task_add('Neev campus walk', %s, null, null, null, false, %s) as id",
        (educator["ask_as"], m),
    )["id"]
    lines = c.execute(
        "select kind, body, task_id from public.chat_messages(%s, null, 50) order by created_at", (th,)
    ).fetchall()
    assert lines[-1]["kind"] == "system" and lines[-1]["task_id"] == t
    as_(c, educator)
    assert th in {r["id"] for r in c.execute("select id from public.chats_list()")}
    as_(c, other)
    assert th not in {r["id"] for r in c.execute("select id from public.chats_list()")}
    assert c.execute("select * from public.chat_messages(%s, null, 50)", (th,)).fetchall() == []
    refused(c, "select public.chat_send(%s, 'hello', '[]', '{}', 'k2')", (th,), "")


def test_the_site_writes_work_only_through_the_doors(c):
    coordinator = person(c, "coordinator")
    as_(c, coordinator)
    c.execute("savepoint s")
    c.execute("set local role app_web")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        c.execute(
            "insert into task (tenant_id, title, asked_by) select tenant_id, 'x', id from staff limit 1"
        )
    c.execute("rollback to savepoint s")


def test_a_staff_number_is_kept_one_way_and_only_they_or_staff_admin_change_it(c):
    coordinator, educator, other = person(c, "coordinator"), person(c, "educator"), person(c, "educator")
    as_(c, coordinator)
    assert (
        one(c, "select public.staff_phone_set(%s, '91234 00001') as p", (educator["ask_as"],))["p"]
        == "+919123400001"
    )
    refused(c, "select public.staff_phone_set(%s, '12345')", (educator["ask_as"],), "not a mobile number")
    as_(c, educator)
    assert (
        one(c, "select phone from public.staff_phone(%s)", (educator["ask_as"],))["phone"] == "+919123400001"
    )
    assert (
        one(c, "select public.staff_phone_set(%s, '+91-91234-56789') as p", (educator["ask_as"],))["p"]
        == "+919123456789"
    )
    refused(
        c, "select public.staff_phone_set(%s, '9123456789')", (other["ask_as"],), "Only the person themselves"
    )
    assert c.execute("select * from public.staff_phone(%s)", (other["ask_as"],)).fetchall() == []
