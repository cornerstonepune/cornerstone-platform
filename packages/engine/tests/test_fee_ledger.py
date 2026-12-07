"""The pay-in-full benefit and the account, reversal and cheque checks (#1050, ADR 0144), on a school of its own. The
charges are built here as rows (the three lines of a Grade 3 child's 1,65,000 year), so nothing depends on raising a
year. Every person is made up; rolled back."""

import os
from datetime import date

import pytest

from engine.core import db
from engine.fees import ledger
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

YEAR = fee_rows.YEAR
DUE1 = date(2027, 3, 20)  # the 1st instalment's date: a payment on it counts, one after it does not


def charged_g3(c, s, family):
    """A made-up Grade 3 child in `family`, charged the year as the plan says: 25,000 + 70,000 + 70,000."""
    kid = fee_rows.a_child(c, s, family, "G3")
    for seq, label, amount, due in [
        (1, "Seat confirmation", 25000, date(2026, 12, 15)),
        (2, "1st instalment", 70000, DUE1),
        (3, "2nd instalment", 70000, date(2027, 11, 20)),
    ]:
        c.execute(
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount,"
            " due_on, recorded_by) values (%s, %s, %s, %s, 'instalment', %s, %s, %s, %s, 'a test')",
            (s["tenant"], s["plan"], family, kid, seq, label, amount, due),
        )
    return kid


def pif_lines(c, kid):
    return c.execute(
        "select kind, benefit, label, amount, due_on, recorded_by from fee_charge where child_id = %s and kind = 'benefit'",
        (kid,),
    ).fetchall()


@pytest.fixture
def school(monkeypatch):
    """Two families of one Grade 3 child each. Whole year 1,65,000; the pay-in-full benefit is 8,250, so a family
    qualifies with 1,56,750 paid by 20 March 2027."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["paid"], s["short"] = fee_rows.a_family(c, s), fee_rows.a_family(c, s)
        s["paid_kid"], s["short_kid"] = charged_g3(c, s, s["paid"]), charged_g3(c, s, s["short"])
        fee_rows.a_payment(c, s, s["paid"], 156750, DUE1)
        fee_rows.a_payment(c, s, s["short"], 156749, DUE1)
        yield c, s
        c.rollback()


def test_a_family_that_paid_the_year_by_the_first_instalment_gets_the_benefit_once(school):
    c, s = school
    counts = ledger.pay_in_full(c, YEAR, by="a test")
    assert counts == {"families": 2, "granted": 1, "already": 0, "not_paid": 1, "lines": 1}
    assert pif_lines(c, s["paid_kid"]) == [
        {
            "kind": "benefit",
            "benefit": "pay_in_full",
            "label": "Pay-in-full benefit",
            "amount": -8250,
            "due_on": DUE1,
            "recorded_by": "a test",
        }
    ]
    assert pif_lines(c, s["short_kid"]) == []
    again = ledger.pay_in_full(c, YEAR, by="a test")
    assert again == {"families": 2, "granted": 0, "already": 1, "not_paid": 1, "lines": 0}
    assert len(pif_lines(c, s["paid_kid"])) == 1


def test_a_dry_run_counts_and_writes_nothing(school):
    c, s = school
    counts = ledger.pay_in_full(c, YEAR, by="a test", dry_run=True)
    assert (counts["granted"], counts["lines"]) == (1, 1)
    assert pif_lines(c, s["paid_kid"]) == []


def test_the_account_and_the_payments_never_changed_checks_pass(school):
    c, s = school
    typed_wrong = fee_rows.a_payment(c, s, s["paid"], 5000, date(2027, 3, 1))
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " values (%s, %s, -5000, '2027-03-02', 'transfer', 'UTR', %s, 'typed wrong', 'a test')",
        (s["tenant"], s["paid"], typed_wrong),
    )
    assert ledger.check_balance(c, s["tenant"]) == (
        True,
        "PASS account-balance: 2 families, owed 330000, paid 313499, balance 16501",
    )
    ok, line = ledger.check_never_changed(c, s["tenant"])
    assert ok and line.startswith("PASS payments-never-changed:") and line.endswith("none edited")


def test_cheques_are_counted_cleared_bounced_and_waiting(school):
    c, s = school
    cheques = [fee_rows.a_payment(c, s, s["paid"], 1000 + n, DUE1, "cheque", f"00012{n}") for n in range(3)]
    for payment, event in zip(cheques, ["cleared", "bounced"], strict=False):
        c.execute(
            "insert into fee_cheque_event (tenant_id, payment_id, event, on_date, recorded_by)"
            " values (%s, %s, %s, '2027-03-25', 'a test')",
            (s["tenant"], payment, event),
        )
    assert ledger.check_cheques(c, s["tenant"]) == (
        True,
        "PASS cheques: 3 recorded, 1 cleared, 1 bounced and back on the balance, 1 waiting",
    )


def test_the_pay_in_full_check_passes_after_the_run_and_fails_on_a_benefit_too_big(school):
    c, s = school
    ledger.pay_in_full(c, YEAR, by="a test")
    assert ledger.check_pay_in_full(c, s["tenant"]) == (
        True,
        "PASS pay-in-full: 1 families paid in full, each benefit on the annual fee",
    )
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, benefit, label, amount, due_on,"
        " recorded_by) values (%s, %s, %s, %s, 'benefit', 'pay_in_full', 'Pay-in-full benefit', -8251, %s, 'a test')",
        (s["tenant"], s["plan"], s["short"], s["short_kid"], DUE1),
    )
    ok, line = ledger.check_pay_in_full(c, s["tenant"])
    assert not ok and line.startswith("FAIL pay-in-full:")
