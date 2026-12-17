"""The parent desk's doors (ADR 0145), read the way the website reads them (role app_web): a parent reaches only their
own family; an absence needs a child and its dates; the office sees every absence and concern, a grievance only the
roles named for it, an educator nothing; an answer is given once and the parent sees it. All rows are made up and
rolled back."""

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


def test_a_parent_sees_only_their_own_familys_children_and_account(school):
    a, b = school["a"], school["b"]
    kids = desk.as_web(school, None, "select child_id from pii.parent_children(%s)", (a["parent"],))
    assert [k["child_id"] for k in kids] == [a["child"]]
    mine = desk.as_web(school, None, "select * from pii.parent_account(%s)", (a["parent"],))
    theirs = desk.as_web(school, None, "select * from pii.parent_account(%s)", (b["parent"],))
    assert (mine[0]["owed"], mine[0]["paid"], mine[0]["due_now"], mine[0]["next_amount"]) == (
        17000,
        0,
        10000,
        7000,
    )
    assert (theirs[0]["owed"], theirs[0]["paid"], theirs[0]["balance"], theirs[0]["due_now"]) == (
        0,
        5000,
        -5000,
        0,
    )


def test_a_parent_cannot_file_about_another_familys_child(school):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        desk.as_web(
            school,
            None,
            "select pii.file_parent_request(%s, %s, 'concern', 'words', null, null, 'page')",
            (school["a"]["parent"], school["b"]["child"]),
        )


def test_an_absence_needs_a_child_and_its_dates_in_order(school):
    a = school["a"]
    for child, dates in (
        (None, ("2027-01-04", "2027-01-05")),
        (a["child"], (None, None)),
        (a["child"], ("2027-01-05", "2027-01-04")),
    ):
        with pytest.raises(psycopg.errors.CheckViolation):
            desk.as_web(
                school,
                None,
                "select pii.file_parent_request(%s, %s, 'absence', 'ill', %s, %s, 'page')",
                (a["parent"], child, *dates),
            )


def test_the_office_sees_all_a_special_educator_no_grievance_a_teacher_nothing(school):
    a = school["a"]
    desk.file(school, a["parent"], "absence", a["child"], dates=("2027-01-04", "2027-01-05"))
    desk.file(school, a["parent"], "concern")
    desk.file(school, a["parent"], "grievance")
    seen = {
        who: sorted(r["kind"] for r in desk.as_web(school, who, "select kind from pii.office_requests('t')"))
        for who in ("office", "special", "teacher", None)
    }
    assert seen == {
        "office": ["absence", "concern", "grievance"],
        "special": ["absence", "concern"],
        "teacher": [],
        None: [],
    }


def test_an_answer_is_given_once_and_the_parent_sees_it(school):
    a = school["a"]
    req = desk.file(school, a["parent"], "concern")
    answer = "select pii.answer_parent_request(%s, %s, 'office@example.test') as ok"
    assert desk.as_web(school, "teacher", answer, (req, "no"))[0]["ok"] is False
    school["c"].execute("set local role app_web")
    school["c"].execute("select set_config('app.staff_id', %s, true)", (school["entry"]["office"],))
    assert school["c"].execute(answer, (req, "We will call you.")).fetchone()["ok"] is True
    assert school["c"].execute(answer, (req, "Again")).fetchone()["ok"] is False
    school["c"].execute("reset role")
    got = desk.as_web(school, None, "select answer from pii.parent_requests(%s)", (a["parent"],))
    assert [g["answer"] for g in got] == ["We will call you."]


def test_the_website_cannot_read_the_requests_table_itself(school):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        desk.as_web(school, "office", "select count(*) from pii.parent_request")


def test_next_payment_skips_a_due_date_that_adds_up_to_nothing(school):
    """ADR 0248 item 8: a line moved off a date leaves the line and its reversal there; the next payment is the date
    after it, never Rs 0."""
    c, t, a = school["c"], school["tenant"], school["a"]
    with c.cursor() as cur:
        cur.execute("select id from fee_plan where tenant_id = %s and year_label = '2027-28'", (t,))
        plan = cur.fetchone()["id"]
        cur.execute(
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount,"
            " due_on, recorded_by) values (%s, %s, %s, %s, 'instalment', 3, 'Instalment', 1500, current_date + 10,"
            " 'f3 desk') returning id",
            (t, plan, a["family"], a["child"]),
        )
        line = cur.fetchone()["id"]
        cur.execute(
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses,"
            " note, recorded_by) values (%s, %s, %s, %s, 'reversal', 'Reversal: Instalment', -1500,"
            " current_date + 10, %s, 'moved', 'f3 desk')",
            (t, plan, a["family"], a["child"], line),
        )
    mine = desk.as_web(school, None, "select next_amount from pii.parent_account(%s)", (a["parent"],))
    assert mine[0]["next_amount"] == 7000
