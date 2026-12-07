"""The fee plan's maths against the two 2027-28 fee sheets (#1048, ADR 0144): the seeded plan read back, each worked
example to the rupee, the December joiner's part-year fee, a benefit and the cap. A school of its own; rolled back."""

import os
from datetime import date
from decimal import Decimal

import pytest

from engine.core import db
from engine.fees import plan
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

RAISED = date(2026, 12, 8)


@pytest.fixture
def p(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        yield c, s, plan.load(c, s["tenant"], fee_rows.YEAR)
        c.rollback()


def _as(lines):
    return [(x.kind, x.label, x.amount, x.due_on) for x in lines]


def test_the_seeded_plan_is_read_back(p):
    _, _, pl = p
    assert pl.year_label == "2027-28" and (pl.starts_on, pl.ends_on) == (date(2027, 6, 1), date(2028, 5, 31))
    assert pl.annual["KG"] == 130000 and pl.band_of["G5"] == "G2-4" and pl.band_of["K1"] == "KG"
    assert [i.seq for i in pl.instalments] == [1, 2, 3]
    assert [o.code for o in pl.one_time] == ["registration", "admission"]
    assert pl.part_year[12] == 6 and pl.benefit_cap == 10000 and pl.sibling_percent == 5


def test_an_unknown_year_has_no_plan(p):
    c, s, _ = p
    with pytest.raises(LookupError):
        plan.load(c, s["tenant"], "2031-32")


def test_existing_nursery_pays_as_the_sheet_example(p):
    _, _, pl = p
    assert _as(plan.schedule(pl, "N", plan.CONTINUING, None, RAISED)) == [
        ("instalment", "Seat confirmation", 25000, date(2026, 12, 15)),
        ("instalment", "1st instalment", 42500, date(2027, 3, 20)),
        ("instalment", "2nd instalment", 42500, date(2027, 11, 20)),
    ]


def test_a_new_grade_3_child_pays_as_the_sheet_example(p):
    _, _, pl = p
    lines = plan.schedule(pl, "G3", plan.NEW, None, RAISED)
    assert _as(lines) == [
        ("one_time", "Registration fee", 1000, RAISED),
        ("one_time", "Admission fee", 10000, RAISED),
        ("instalment", "Seat booking advance", 25000, RAISED),
        ("instalment", "1st instalment", 70000, date(2027, 3, 20)),
        ("instalment", "2nd instalment", 70000, date(2027, 11, 20)),
    ]
    assert sum(x.amount for x in lines) == 176000
    assert [x.one_time_code for x in lines[:2]] == ["registration", "admission"]
    assert [x.instalment_seq for x in lines[2:]] == [1, 2, 3]


def test_joining_in_december_pays_six_months_and_the_one_time_fees_in_full(p):
    _, _, pl = p
    joined = date(2027, 12, 1)
    assert plan.annual_fee(pl, "G1", joined) == 75000
    lines = plan.schedule(pl, "G1", plan.NEW, joined, RAISED)
    assert sum(x.amount for x in lines) == 86000
    assert (lines[-1].instalment_seq, lines[-1].amount, lines[-1].due_on) == (3, 50000, joined)


def test_a_benefit_and_the_cap(p):
    assert plan.benefit(Decimal(165000), Decimal(5)) == 8250
    assert plan.capped(Decimal(10000), Decimal(8250), Decimal(8250)) == (8250, 1750)


def test_every_worked_example_comes_out_to_the_rupee(p):
    c, s, _ = p
    assert plan.check_examples(c, s["tenant"]) == (True, "PASS worked-examples: 11 of 11 to the rupee")
