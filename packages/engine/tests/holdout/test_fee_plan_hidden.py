"""Hidden (#1048): the fee maths' edges a model fitting the visible tests could miss. Money: whole rupees, half up for a
part-year fee and a benefit; instalments that always add up; the cap; a grade with no band; one school's plan only."""

import os
from dataclasses import replace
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


def test_a_part_year_fee_is_rounded_half_up_to_the_rupee(p):
    _, _, pl = p
    assert plan.annual_fee(pl, "N", date(2028, 1, 15)) == 45833  # 1,10,000 × 5 / 12 = 45,833.33
    assert plan.annual_fee(pl, "N", date(2027, 6, 1)) == 110000  # the first day is not part-way
    assert plan.annual_fee(pl, "N", date(2027, 6, 2)) == 110000  # June: all 12 months
    assert plan.annual_fee(pl, "N", date(2028, 7, 1)) == 110000  # after the year: not part-way


def test_a_part_year_fee_below_the_seat_line_is_one_line(p):
    _, _, pl = p
    lines = plan.schedule(pl, "PG", plan.CONTINUING, date(2028, 5, 2), RAISED)
    assert [(x.label, x.amount) for x in lines] == [("Seat confirmation", 8000)]


def test_a_part_year_joiner_before_november_pays_the_rest_in_november(p):
    _, _, pl = p
    lines = plan.schedule(pl, "G1", plan.NEW, date(2027, 9, 10), RAISED)  # 9 months: 1,12,500
    assert [(x.label, x.amount, x.due_on) for x in lines[2:]] == [
        ("Seat booking advance", 25000, RAISED),
        ("2nd instalment", 87500, date(2027, 11, 20)),
    ]


def test_odd_instalments_round_down_and_the_last_takes_the_rest(p):
    _, _, pl = p
    odd = replace(pl, annual={**pl.annual, "G1": Decimal(100001)})
    lines = plan.schedule(odd, "G1", plan.CONTINUING, None, RAISED)
    assert [x.amount for x in lines] == [25000, 37500, 37501]


def test_a_benefit_rounds_half_up(p):
    assert plan.benefit(Decimal(45833), Decimal(5)) == 2292
    assert plan.benefit(Decimal(30), Decimal(5)) == 2
    assert plan.benefit(Decimal(10), Decimal("2.5")) == 0


def test_the_cap_holds_when_the_sibling_benefit_alone_passes_it(p):
    assert plan.capped(Decimal(10000), Decimal(12000), Decimal(8000)) == (10000, 0)
    assert plan.capped(Decimal(10000), Decimal(4800), Decimal(4800)) == (4800, 4800)


def test_a_grade_with_no_band_has_no_fee_and_no_lines(p):
    _, _, pl = p
    assert plan.annual_fee(pl, "G6", None) is None
    assert plan.schedule(pl, "G6", plan.CONTINUING, None, RAISED) == []


def test_a_plan_is_read_for_its_own_school_only(p, monkeypatch):
    c, s, _ = p
    other = fee_rows.a_fee_school(c, monkeypatch)
    c.execute("update fee_band set annual_fee = 1 where tenant_id = %s and code = 'KG'", (other["tenant"],))
    assert plan.load(c, s["tenant"], fee_rows.YEAR).annual["KG"] == 130000


def test_a_wrong_example_fails_the_check(p):
    c, s, _ = p
    c.execute(
        "update fee_example set total = total + 1 where tenant_id = %s and name = 'Existing: Nursery'",
        (s["tenant"],),
    )
    ok, line = plan.check_examples(c, s["tenant"])
    assert not ok and line == "FAIL worked-examples: 10 of 11 to the rupee; wrong: Existing: Nursery"
