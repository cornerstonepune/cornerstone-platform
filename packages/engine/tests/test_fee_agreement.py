"""An agreed fee and its own instalments for one child's year (ADR 0228, `public.fee_agree`): the child's instalments
still to come and sibling benefit are reversed and the agreed ones charged, in one transaction; what is already due
stays; only someone holding `fee_terms` may; the totals, dates, a refund and a pay-in-full family are refused with nothing
written; a later raise, a reprice and the sibling check leave an agreed child alone; the parent reads the school's fee,
the agreed fee and the instalments, never the reason. Every person is made up; rolled back."""

import os
from datetime import date, timedelta
from decimal import Decimal

import psycopg
import pytest
from psycopg.types.json import Jsonb

from engine.core import db
from engine.fees import charges, reprice
from tests import fee_rows, rows
from tests.fee_rows import YEAR

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def school(monkeypatch):
    """Arjun (Grade 3, born 2018) and Riya (K2, born 2021), one family, both continuing in 2027-28, charged; Nimish
    (an owner, so he holds `fee_terms`) is asking."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        fam = fee_rows.a_family(c, s)
        s["family"] = fam
        s["arjun"] = fee_rows.a_child(c, s, fam, "G3", birthday=date(2018, 5, 1), first="Arjun")
        s["riya"] = fee_rows.a_child(c, s, fam, "K2", birthday=date(2021, 3, 1), first="Riya")
        charges.raise_year(c, YEAR, by="a test")
        s["today"] = c.execute("select internal.school_day(%s, now()) as d", (s["tenant"],)).fetchone()["d"]
        owner = rows.a_person(c, "owner@agree.test", "Nimish Test", "owner", tenant=s["tenant"])
        rows.asking_as(c, owner)
        yield c, s
        c.rollback()


def _instalments(c, child, plan_id):
    return c.execute(
        "select c.label, c.amount, c.due_on, c.agreement_id from fee_charge c where c.child_id = %s and c.plan_id = %s"
        " and c.kind = 'instalment'" + charges.LIVE + " order by c.due_on, c.instalment_seq",
        (child, plan_id),
    ).fetchall()


def _sibling(c, child, plan_id):
    return c.execute(
        "select count(*) as n from fee_charge c where c.child_id = %s and c.plan_id = %s and c.benefit = 'sibling'"
        + charges.LIVE,
        (child, plan_id),
    ).fetchone()["n"]


def _due(c, s, child):
    """What of the child's year is already due (stays as it is)."""
    return sum(
        (x["amount"] for x in _instalments(c, child, s["plan"]) if x["due_on"] <= s["today"]), Decimal(0)
    )


def _agree(c, s, child, agreed, lines, why="Two children joining", year=YEAR):
    return c.execute(
        "select public.fee_agree(%s, %s, %s, %s, %s, %s, 'Nimish Test') as id",
        (s["family"], child, year, agreed, why, Jsonb(lines)),
    ).fetchone()["id"]


def _plan_for(c, s, child, agreed):
    """Two instalments in 30 and 90 days that, with what is already due, make `agreed`."""
    rest = Decimal(agreed) - _due(c, s, child)
    first = (rest / 2).quantize(Decimal(1))
    return [
        {"label": "1st instalment", "due_on": str(s["today"] + timedelta(days=30)), "amount": str(first)},
        {
            "label": "2nd instalment",
            "due_on": str(s["today"] + timedelta(days=90)),
            "amount": str(rest - first),
        },
    ]


def test_an_agreed_fee_replaces_the_instalments_to_come_and_the_sibling_benefit(school):
    c, s = school
    assert _sibling(c, s["riya"], s["plan"]) == 1
    due = _due(c, s, s["riya"])
    a = _agree(c, s, s["riya"], 120000, _plan_for(c, s, s["riya"], 120000))
    lines = _instalments(c, s["riya"], s["plan"])
    assert sum(x["amount"] for x in lines) == 120000
    assert [x["amount"] for x in lines if x["due_on"] <= s["today"]] == (
        [due] if due else []
    )  # already due: as it was
    assert all(x["agreement_id"] == a for x in lines if x["due_on"] > s["today"])
    assert _sibling(c, s["riya"], s["plan"]) == 0  # no sibling benefit on top of an agreed fee
    row = c.execute("select * from fee_agreement where id = %s", (a,)).fetchone()
    assert (row["school_fee"], row["agreed_fee"], row["reason"], row["set_by"]) == (
        130000,
        120000,
        "Two children joining",
        "Nimish Test",
    )
    notes = c.execute(
        "select distinct note from fee_charge where child_id = %s and kind = 'reversal'", (s["riya"],)
    ).fetchall()
    assert [n["note"] for n in notes] == ["Agreed fee: Two children joining"]
    assert (
        sum(x["amount"] for x in _instalments(c, s["arjun"], s["plan"])) == 165000
    )  # the brother is untouched


def test_a_second_change_supersedes_the_first_and_keeps_the_schools_fee(school):
    c, s = school
    first = _agree(c, s, s["riya"], 120000, _plan_for(c, s, s["riya"], 120000))
    second = _agree(c, s, s["riya"], 110000, _plan_for(c, s, s["riya"], 110000), why="Hardship")
    row = c.execute("select * from fee_agreement where id = %s", (second,)).fetchone()
    assert (row["supersedes"], row["school_fee"], row["agreed_fee"]) == (first, 130000, 110000)
    assert sum(x["amount"] for x in _instalments(c, s["riya"], s["plan"])) == 110000


@pytest.mark.parametrize(
    ("change", "words"),
    [
        (lambda s, p: (125000, p), "add up to"),
        (
            lambda s, p: (120000, [{**p[0], "due_on": str(s["today"])}, p[1]]),
            "due after today",
        ),
        (lambda s, p: (120000, [{**p[0], "label": " "}, p[1]]), "has a name"),
        (lambda s, p: (120000, [{**p[0], "amount": "0"}, p[1]]), "above 0"),
    ],
)
def test_wrong_instalments_are_refused_with_nothing_written(school, change, words):
    c, s = school
    agreed, lines = change(s, _plan_for(c, s, s["riya"], 120000))
    n = c.execute("select count(*) as n from fee_charge where family_id = %s", (s["family"],)).fetchone()["n"]
    c.execute("savepoint x")
    with pytest.raises(psycopg.errors.RaiseException, match=words):
        _agree(c, s, s["riya"], agreed, lines)
    c.execute("rollback to savepoint x")
    assert (
        c.execute("select count(*) as n from fee_charge where family_id = %s", (s["family"],)).fetchone()["n"]
        == n
    )


def test_only_someone_holding_agreed_fees_may(school):
    c, s = school
    rows.asking_as(c, rows.a_person(c, "office@agree.test", "Office Test", "office", tenant=s["tenant"]))
    with pytest.raises(psycopg.errors.RaiseException, match="may agree fees"):
        _agree(c, s, s["riya"], 120000, _plan_for(c, s, s["riya"], 120000))


def test_a_reason_is_required_and_a_refund_is_not_made_here(school):
    c, s = school
    c.execute("savepoint x")
    with pytest.raises(psycopg.errors.RaiseException, match="says why"):
        _agree(c, s, s["riya"], 120000, _plan_for(c, s, s["riya"], 120000), why="  ")
    c.execute("rollback to savepoint x")
    fee_rows.a_payment(c, s, s["family"], 290000, s["today"])  # the family has paid the whole year
    with pytest.raises(psycopg.errors.RaiseException, match="paid more than the agreed fee"):
        _agree(c, s, s["riya"], 100000, _plan_for(c, s, s["riya"], 100000))


def test_a_raise_a_reprice_and_the_sibling_check_leave_an_agreed_child_alone(school):
    c, s = school
    _agree(c, s, s["riya"], 120000, _plan_for(c, s, s["riya"], 120000))
    charges.raise_year(c, YEAR, by="a test", family=s["family"])
    assert _sibling(c, s["riya"], s["plan"]) == 0
    assert sum(x["amount"] for x in _instalments(c, s["riya"], s["plan"])) == 120000
    ok, line = charges.check_sibling(c, s["tenant"])
    assert ok, line
    got = reprice.child(
        c, s["riya"], YEAR, "G1", campus=s["gurukul"], daycare=False, by="office@test", why="a year less"
    )
    assert (got["repriced"], got["agreed"]) == (False, True)
    assert sum(x["amount"] for x in _instalments(c, s["riya"], s["plan"])) == 120000
    grade = c.execute(
        "select yp.grade_code from year_programme yp where yp.child_id = %s", (s["riya"],)
    ).fetchone()["grade_code"]
    assert grade == "G1"  # the programme moved; the agreed fee stayed


def test_the_parent_reads_the_schools_fee_the_agreed_fee_and_the_dates_never_the_reason(school):
    c, s = school
    _agree(c, s, s["riya"], 120000, _plan_for(c, s, s["riya"], 120000), why="secret words")
    parent = c.execute(
        "insert into parent (tenant_id, family_id) values (%s, %s) returning id", (s["tenant"], s["family"])
    ).fetchone()["id"]
    got = c.execute("select * from pii.parent_fee_terms(%s)", (parent,)).fetchall()
    assert len(got) == 1
    r = got[0]
    assert (r["child_first_name"], r["year_label"], r["school_fee"], r["agreed_fee"]) == (
        "Riya",
        YEAR,
        130000,
        120000,
    )
    assert sum(Decimal(str(x["amount"])) for x in r["lines"]) == 120000
    assert "secret" not in str(r)
    other = c.execute(
        "insert into parent (tenant_id, family_id) values (%s, %s) returning id",
        (s["tenant"], fee_rows.a_family(c, s)),
    ).fetchone()["id"]
    assert c.execute("select * from pii.parent_fee_terms(%s)", (other,)).fetchall() == []
