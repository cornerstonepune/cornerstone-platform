"""Hidden: the parent's fee statement door (ADR 0215) at its edges. All rows are made up and rolled back."""

import os
import uuid

import pytest

from engine.core import db
from tests import parent_desk_rows as desk

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

STATEMENT = "select * from pii.parent_statement(%s)"


@pytest.fixture
def school():
    with db.connect() as c:
        yield desk.a_desk_school(c)
        c.rollback()


def _balance(s, family):
    return (
        s["c"]
        .execute("select balance from fee_account where family_id = %s", (family,))
        .fetchone()["balance"]
    )


def test_a_parent_sees_only_their_own_familys_charges_and_payments(school):
    a, b = school["a"], school["b"]
    rows = desk.as_web(school, None, STATEMENT, (a["parent"],))
    assert [(r["entry"], r["charged"], r["due"]) for r in rows] == [
        ("charge", 10000, True),
        ("charge", 7000, False),
    ]
    assert rows[-1]["balance"] == _balance(school, a["family"]) == 17000
    theirs = desk.as_web(school, None, STATEMENT, (b["parent"],))
    assert [(r["entry"], r["paid"], r["route"]) for r in theirs] == [("payment", 5000, "transfer")]
    assert theirs[-1]["balance"] == _balance(school, b["family"]) == -5000


def test_the_other_parent_of_the_family_sees_the_same_statement(school):
    a = school["a"]
    one = desk.as_web(school, None, STATEMENT, (a["parents"][0],))
    two = desk.as_web(school, None, STATEMENT, (a["parents"][1],))
    assert one == two and len(one) == 2


def test_an_unknown_parent_sees_nothing(school):
    assert desk.as_web(school, None, STATEMENT, (uuid.uuid4(),)) == []


def test_a_reversed_payment_and_its_reversal_leave_together_and_the_balance_still_holds(school):
    c, t, a = school["c"], school["tenant"], school["a"]
    paid = c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, recorded_by)"
        " values (%s, %s, 4000, current_date, 'transfer', 'made up') returning id",
        (t, a["family"]),
    ).fetchone()["id"]
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reverses, note, recorded_by)"
        " values (%s, %s, -4000, current_date, 'transfer', %s, 'entered twice', 'made up')",
        (t, a["family"], paid),
    )
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, recorded_by)"
        " values (%s, %s, 3000, current_date, 'transfer', 'made up')",
        (t, a["family"]),
    )
    rows = desk.as_web(school, None, STATEMENT, (a["parent"],))
    assert [r["paid"] for r in rows if r["entry"] == "payment"] == [3000]
    assert rows[-1]["balance"] == _balance(school, a["family"]) == 14000


def test_nothing_the_office_writes_for_itself_leaves_the_door(school):
    cols = desk.as_web(school, None, STATEMENT, (school["a"]["parent"],))[0].keys()
    assert not {"note", "recorded_by", "family_id", "tenant_id"} & set(cols)
