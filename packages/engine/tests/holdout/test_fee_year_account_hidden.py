"""Hidden: the oldest-charge-first split across fee years (#1154, ADR 0161), at its edges. Every person is made up;
rolled back."""

import os
from datetime import date

import pytest

from engine.core import db
from engine.fees import ledger
from tests import fee_rows
from tests.test_fee_year_account import DUE1, OLD_DUE, YEAR, a_copied_year, a_line, steps, years

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["old"] = a_copied_year(c, s)
        s["family"] = fee_rows.a_family(c, s)
        s["kid"] = fee_rows.a_child(c, s, s["family"], "G3")
        yield c, s
        c.rollback()


def g3_year(c, s, family, kid):
    for seq, label, amount, due in [
        (1, "Seat confirmation", 25000, date(2026, 12, 15)),
        (2, "1st instalment", 70000, DUE1),
        (3, "2nd instalment", 70000, date(2027, 11, 20)),
    ]:
        a_line(c, s, s["plan"], family, kid, seq, label, amount, due)


def test_on_the_same_due_date_the_older_year_is_paid_first(school):
    c, s = school
    a_line(c, s, s["old"], s["family"], s["kid"], 2, "1st instalment", 30000, date(2026, 12, 15))
    g3_year(c, s, s["family"], s["kid"])
    fee_rows.a_payment(c, s, s["family"], 40000, date(2026, 12, 15))
    assert years(c, s["family"]) == {"2026-27": (30000, 30000, 0), YEAR: (165000, 10000, 155000)}


def test_a_later_dated_line_of_the_older_year_waits_for_an_earlier_line_of_the_newer_year(school):
    c, s = school
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on,"
        " recorded_by) values (%s, %s, %s, %s, 'service', 'transport', 'Transport', 9000, '2027-04-25', 'a test')",
        (s["tenant"], s["old"], s["family"], s["kid"]),
    )
    g3_year(c, s, s["family"], s["kid"])
    fee_rows.a_payment(c, s, s["family"], 25000, date(2026, 12, 10))
    assert years(c, s["family"]) == {"2026-27": (9000, 0, 9000), YEAR: (165000, 25000, 140000)}


def test_another_familys_payment_moves_nothing(school):
    c, s = school
    a_line(c, s, s["old"], s["family"], s["kid"], 2, "1st instalment", 50000, OLD_DUE)
    other = fee_rows.a_family(c, s)
    fee_rows.a_payment(c, s, other, 50000, date(2026, 12, 10))
    assert years(c, s["family"]) == {"2026-27": (50000, 0, 50000)}
    assert steps(c, s["family"]) == [(OLD_DUE, 50000, 0)]


def test_a_family_with_nothing_paid_owes_every_step_in_full(school):
    c, s = school
    a_line(c, s, s["old"], s["family"], s["kid"], 2, "1st instalment", 50000, OLD_DUE)
    g3_year(c, s, s["family"], s["kid"])
    assert [paid for _, _, paid in steps(c, s["family"])] == [0, 0, 0, 0]
    assert ledger.check_year_balance(c, s["tenant"])[0]


def test_a_later_older_year_line_does_not_stop_pay_in_full(school):
    c, s = school
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on,"
        " recorded_by) values (%s, %s, %s, %s, 'service', 'transport', 'Transport April', 4000, '2027-04-25', 'a test')",
        (s["tenant"], s["old"], s["family"], s["kid"]),
    )
    g3_year(c, s, s["family"], s["kid"])
    fee_rows.a_payment(c, s, s["family"], 156750, DUE1)
    counts = ledger.pay_in_full(c, YEAR, by="a test")
    assert (counts["granted"], counts["not_paid"]) == (1, 0)


def test_the_pay_in_full_check_fails_a_benefit_given_while_last_year_was_owed(school):
    c, s = school
    a_line(c, s, s["old"], s["family"], s["kid"], 2, "1st instalment", 50000, OLD_DUE)
    g3_year(c, s, s["family"], s["kid"])
    fee_rows.a_payment(c, s, s["family"], 156750, DUE1)
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, benefit, label, amount, due_on,"
        " recorded_by) values (%s, %s, %s, %s, 'benefit', 'pay_in_full', 'Pay-in-full benefit', -8250, %s, 'a test')",
        (s["tenant"], s["plan"], s["family"], s["kid"], DUE1),
    )
    ok, line = ledger.check_pay_in_full(c, s["tenant"])
    assert not ok and line.startswith("FAIL pay-in-full:")
