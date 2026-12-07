"""Hidden: who sees a parent's ticket (ADR 0147 items 5 and 10), read the way the website reads it (role app_web): a
chat is seen by its class label — the coordinator every class, the class educator their own, nobody signed in none — and
no door gives the website a parent's phone. The engine routes a new chat by a parent's children's classes today, ids
only, and reads a form's names through one logged door. The website marks a sign-in link used and changes nothing else
of it. All rows are made up and rolled back."""

import os

import psycopg
import pytest

from engine.core import db
from tests import parent_desk_rows as desk

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def school():
    with db.connect() as c:
        yield desk.a_desk_school(c)
        c.rollback()


def test_the_website_is_given_no_parents_phones_to_find_chats_by(school):
    """ADR 0147 item 10: a chat is seen by its class label. No door hands a member of staff the parents' phones."""
    c = school["c"]
    doors = c.execute(
        "select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace"
        " where n.nspname = 'pii' and p.proname in ('my_ticket_parents', 'may_see_ticket')"
        " and has_function_privilege('app_web', p.oid, 'execute')"
    ).fetchall()
    assert doors == []
    assert (
        desk.as_web(school, "teacher", "select phone from pii.parent") == []
    )  # a row rule, F1's: no phone reaches them


def test_a_new_chat_is_routed_by_the_childs_class_today_and_the_engine_reads_ids_only(school):
    c, a, t = school["c"], school["a"], school["tenant"]
    ask = "select child_id, class_id from pii.parent_class(%s)"
    today = c.execute(
        "select class_id from enrolment where child_id = %s and to_date is null", (a["child"],)
    ).fetchone()["class_id"]
    with c.transaction(force_rollback=True):
        c.execute("set local role app_engine")
        got = c.execute(ask, (a["parent"],)).fetchall()
        assert [(r["child_id"], r["class_id"]) for r in got] == [(a["child"], today)]
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        desk.as_web(school, "office", ask, (a["parent"],))  # the engine's door only
    # a move dated next week: the chat is still routed to the class the child sits in today, as `my_ids` reads a class
    c.execute("update enrolment set to_date = current_date + 7 where child_id = %s", (a["child"],))
    later = c.execute(
        "insert into school_class (tenant_id, campus_id, academic_year_id, grade_code, section)"
        " select tenant_id, campus_id, academic_year_id, grade_code, 'G' from school_class where id = %s returning id",
        (today,),
    ).fetchone()["id"]
    c.execute(
        "insert into enrolment (tenant_id, child_id, class_id, roll_no, from_date, recorded_by)"
        " values (%s, %s, %s, '1', current_date + 7, 'f3 desk')",
        (t, a["child"], later),
    )
    assert [r["class_id"] for r in c.execute(ask, (a["parent"],)).fetchall()] == [today]
    desk.file(school, a["parent"], "absence", a["child"], dates=("2027-01-04", "2027-01-05"))
    row = c.execute(
        "select grade_code, section from pii.requests_to_relay(%s, now() - interval '1 day')", (t,)
    ).fetchone()
    assert (row["grade_code"], row["section"]) == ("K2", "F")


def test_the_website_marks_a_link_used_and_changes_nothing_else_of_it(school):
    c, a, b = school["c"], school["a"], school["b"]
    link = c.execute(
        "insert into parent_wa_link (tenant_id, parent_id, phone, token_hash, expires_at)"
        " values (%s, %s, '9000000101', %s, now() + interval '5 minutes') returning id",
        (school["tenant"], a["parent"], f"h-{school['slug']}"),
    ).fetchone()["id"]
    for change, value in (
        ("parent_id = %s", b["parent"]),
        ("phone = %s", "9000000201"),
        ("token_hash = %s", "x"),
    ):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            desk.as_web(
                school, None, f"update parent_wa_link set {change} where id = %s returning id", (value, link)
            )
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        desk.as_web(school, None, "delete from parent_wa_link where id = %s returning id", (link,))
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        desk.as_web(
            school,
            None,
            "insert into parent_wa_link (tenant_id, parent_id, phone, token_hash, expires_at)"
            " values (%s, %s, '9000000201', 'y', now() + interval '5 minutes') returning id",
            (school["tenant"], b["parent"]),
        )
    used = desk.as_web(
        school, None, "update parent_wa_link set used_at = now() where id = %s returning id", (link,)
    )
    assert [r["id"] for r in used] == [link]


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
