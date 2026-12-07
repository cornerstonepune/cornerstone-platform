"""Hidden: who sees a parent's ticket (ADR 0147 item 5), read the way the website reads it (role app_web): whoever sees the
child — the coordinator every family's parents, the class educator only the parents of their class's children, nobody
signed in nothing. The engine routes a new chat by a parent's children's classes, ids only. All rows are made up and
rolled back."""

import os

import psycopg
import pytest

from engine.core import db
from tests import parent_desk_rows as desk

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

PARENTS = "select parent_id, phone, child_id from pii.my_ticket_parents('f3@example.test')"


@pytest.fixture
def school():
    with db.connect() as c:
        yield desk.a_desk_school(c)
        c.rollback()


def test_whoever_sees_the_child_sees_its_parents_tickets(school):
    a, b = school["a"], school["b"]
    seen = {
        who: {r["phone"] for r in desk.as_web(school, who, PARENTS)} for who in ("office", "teacher", None)
    }
    assert seen == {
        "office": {"9000000101", "9000000102", "9000000201"},
        "teacher": {"9000000101", "9000000102"},  # A's child is in the teacher's class; B's is in none
        None: set(),
    }
    kids = {r["child_id"] for r in desk.as_web(school, "teacher", PARENTS)}
    assert kids == {a["child"]} and b["child"] not in kids


def test_each_row_read_is_logged_and_nobody_unnamed_may_ask(school):
    c = school["c"]
    before = c.execute(
        "select count(*) as n from access_log where action = 'read_ticket_parents'"
    ).fetchone()["n"]
    desk.as_web(school, "teacher", PARENTS)
    with c.transaction(force_rollback=True):
        c.execute("set local role app_web")
        c.execute("select set_config('app.staff_id', %s, true)", (school["entry"]["teacher"],))
        c.execute(PARENTS).fetchall()
        c.execute("reset role")
        after = c.execute(
            "select count(*) as n from access_log where action = 'read_ticket_parents'"
        ).fetchone()["n"]
    assert after == before + 1  # one child row, one log line
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        desk.as_web(school, "teacher", "select * from pii.my_ticket_parents('  ')")


def test_a_new_chat_is_routed_by_the_childs_class_and_the_engine_cannot_read_names(school):
    c, a = school["c"], school["a"]
    with c.transaction(force_rollback=True):
        c.execute("set local role app_engine")
        got = c.execute("select child_id, class_id from pii.parent_class(%s)", (a["parent"],)).fetchall()
        assert [r["child_id"] for r in got] == [a["child"]] and got[0]["class_id"] is not None
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        with c.transaction(force_rollback=True):
            c.execute("set local role app_engine")
            c.execute("select * from pii.my_ticket_parents('x')")


def test_a_whatsapp_link_holds_a_ten_digit_phone_and_lives_ten_minutes_at_most(school):
    c, a = school["c"], school["a"]
    insert = (
        "insert into parent_wa_link (tenant_id, parent_id, phone, token_hash, expires_at)"
        " values (%s, %s, %s, %s, now() + %s::interval)"
    )
    for phone, ttl in (("+919000000101", "5 minutes"), ("9000000101", "11 minutes")):
        with pytest.raises(psycopg.errors.CheckViolation):
            with c.transaction(force_rollback=True):
                c.execute(insert, (school["tenant"], a["parent"], phone, f"h-{phone}-{ttl}", ttl))


def test_desk_chats_are_seen_by_class_never_by_a_parents_phone(school):
    got = {
        who: desk.as_web(school, who, "select all_classes, class_ids from pii.my_ticket_classes()")[0]
        for who in ("office", "teacher", None)
    }
    cls = (
        school["c"]
        .execute(
            "select class_id from enrolment where child_id = %s and to_date is null", (school["a"]["child"],)
        )
        .fetchone()["class_id"]
    )
    assert (got["office"]["all_classes"], got["office"]["class_ids"]) == (True, [])
    assert (got["teacher"]["all_classes"], got["teacher"]["class_ids"]) == (False, [cls])
    assert (got[None]["all_classes"], got[None]["class_ids"]) == (False, [])


def test_the_relay_reads_names_only_through_its_logged_door_as_the_engine(school):
    c, a, b = school["c"], school["a"], school["b"]
    desk.file(school, a["parent"], "absence", a["child"], dates=("2027-01-04", "2027-01-05"))
    desk.file(school, b["parent"], "grievance")
    desk.file(school, a["parent"], "concern")
    c.execute(
        "update pii.parent_request set channel = 'outside' where kind = 'concern' and tenant_id = %s",
        (school["tenant"],),
    )
    read = "select kind, phone, child_first_name, grade_code, section from pii.requests_to_relay(%s, now() - interval '1 day')"
    with c.transaction(force_rollback=True):
        c.execute("set local role app_engine")
        got = c.execute(read, (school["tenant"],)).fetchall()
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            with c.transaction():
                c.execute("select first_name from pii.child limit 1")
        c.execute("reset role")
        logged = c.execute(
            "select count(*) as n from access_log where action = 'relay_request' and tenant_id = %s",
            (school["tenant"],),
        ).fetchone()["n"]
    rows = sorted((g["kind"], g["phone"], g["child_first_name"], g["grade_code"], g["section"]) for g in got)
    assert rows == [
        ("absence", "9000000101", "AChild", "K2", "F"),
        ("grievance", "9000000201", None, None, None),
    ]  # the request filed from outside is not the relay's; a request with no child names none
    assert logged == 1
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        desk.as_web(school, "office", "select * from pii.requests_to_relay(%s, now())", (school["tenant"],))
