"""Hidden: the parent desk's doors at their edges (ADR 0145). All rows are made up and rolled back."""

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


def _kinds(s, who):
    return sorted(r["kind"] for r in desk.as_web(s, who, "select kind from pii.office_requests('t')"))


def test_the_other_parent_of_the_family_does_not_see_what_one_parent_sent(school):
    a = school["a"]
    desk.file(school, a["parents"][0], "grievance")
    other = desk.as_web(school, None, "select id from pii.parent_requests(%s)", (a["parents"][1],))
    assert other == []


def test_an_email_signs_in_one_parent_or_nobody(school):
    t, a, b = school["tenant"], school["a"], school["b"]
    email = (
        school["c"]
        .execute("select email from pii.parent where parent_id = %s", (a["parent"],))
        .fetchone()["email"]
    )
    found = desk.as_web(school, None, "select pii.parent_by_email(%s, %s) as p", (t, f"  {email.upper()} "))
    assert found[0]["p"] == a["parent"]
    school["c"].execute("update pii.parent set email = %s where parent_id = %s", (email, b["parent"]))
    shared = desk.as_web(school, None, "select pii.parent_by_email(%s, %s) as p", (t, email))
    assert shared[0]["p"] is None
    assert desk.as_web(school, None, "select pii.parent_by_email(%s, '') as p", (t,))[0]["p"] is None


def test_a_grievance_with_no_reader_named_is_seen_by_no_one(school):
    desk.file(school, school["a"]["parent"], "grievance")
    school["c"].execute(
        "delete from parent_request_reader where tenant_id = %s and kind = 'grievance'", (school["tenant"],)
    )
    assert _kinds(school, "office") == []


def test_a_reader_whose_grant_has_ended_no_longer_sees_a_grievance(school):
    desk.file(school, school["a"]["parent"], "grievance")
    school["c"].execute(
        "update staff_role_grant set valid_to = current_date - 1"
        " where tenant_id = %s and role_code = 'coordinator'",
        (school["tenant"],),
    )
    assert _kinds(school, "office") == []


def test_a_special_educator_cannot_answer_a_grievance(school):
    req = desk.file(school, school["a"]["parent"], "grievance")
    got = desk.as_web(
        school, "special", "select pii.answer_parent_request(%s, 'seen', 's@example.test') as ok", (req,)
    )
    assert got[0]["ok"] is False


def test_every_request_the_office_reads_is_logged_under_its_reader(school):
    a = school["a"]
    desk.file(school, a["parent"], "concern", a["child"])
    c = school["c"]
    c.execute("set local role app_web")
    c.execute("select set_config('app.staff_id', %s, true)", (school["entry"]["office"],))
    c.execute("select * from pii.office_requests('reader@example.test')").fetchall()
    c.execute("reset role")
    n = c.execute(
        "select count(*) as n from access_log where actor = 'reader@example.test' and action = 'read_request'"
        " and child_id = %s",
        (a["child"],),
    ).fetchone()["n"]
    assert n == 1


def test_the_engine_files_but_never_reads_the_office_list(school):
    c, a = school["c"], school["a"]
    with c.transaction(force_rollback=True):
        c.execute("set local role app_engine")
        made = c.execute(
            "select pii.file_parent_request(%s, null, 'concern', 'from outside', null, null, 'outside') as id",
            (a["parent"],),
        ).fetchone()["id"]
        assert made is not None
    with c.transaction(force_rollback=True), pytest.raises(psycopg.errors.InsufficientPrivilege):
        c.execute("set local role app_engine")
        c.execute("select * from pii.office_requests('engine')")


def test_a_parent_of_no_family_files_nothing(school):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        desk.as_web(
            school,
            None,
            "select pii.file_parent_request(gen_random_uuid(), null, 'concern', 'x', null, null, 'page')",
        )
