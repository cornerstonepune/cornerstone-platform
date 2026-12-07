"""A payment clears the oldest charge first, across fee years (#1154, ADR 0161). A family owes 2026-27 (copied, due 30
Nov 2026) and 2027-28 (a Grade 3 year: 25,000 on 15 Dec 2026, 70,000 on 20 Mar 2027, 70,000 on 20 Nov 2027). The views
`fee_due_step` and `fee_year_account` split its payments; `engine fees pay-in-full` and `engine fees check year-balance`
read them. Every person is made up; rolled back."""

import os
from datetime import date

import pytest

from engine.core import db
from engine.fees import check, ledger
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

YEAR = fee_rows.YEAR
DUE1 = date(2027, 3, 20)
OLD_DUE = date(2026, 11, 30)


def a_copied_year(c, s) -> str:
    """The school's 2026-27 plan, copied from the office's sheet (ADR 0158)."""
    return c.execute(
        "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent,"
        " benefit_cap, late_fee_per_day, referral_amount, switching_months, match_days, rules)"
        " values (%s, '2026-27', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied') returning id",
        (s["tenant"],),
    ).fetchone()["id"]


def a_line(c, s, plan, family, kid, seq, label, amount, due):
    return c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on,"
        " recorded_by) values (%s, %s, %s, %s, 'instalment', %s, %s, %s, %s, 'a test') returning id",
        (s["tenant"], plan, family, kid, seq, label, amount, due),
    ).fetchone()["id"]


def years(c, family) -> dict[str, tuple[int, int, int]]:
    """year label → (owed, paid, balance) from fee_year_account."""
    rows = c.execute(
        "select p.year_label, a.owed, a.paid, a.balance from fee_year_account a join fee_plan p on p.id = a.plan_id"
        " where a.family_id = %s",
        (family,),
    ).fetchall()
    return {r["year_label"]: (int(r["owed"]), int(r["paid"]), int(r["balance"])) for r in rows}


def steps(c, family) -> list[tuple[date, int, int]]:
    """(due_on, amount, paid) from fee_due_step, oldest first."""
    rows = c.execute(
        "select d.due_on, d.amount, d.paid from fee_due_step d join fee_plan p on p.id = d.plan_id"
        " where d.family_id = %s order by d.due_on, p.starts_on",
        (family,),
    ).fetchall()
    return [(r["due_on"], int(r["amount"]), int(r["paid"])) for r in rows]


@pytest.fixture
def school(monkeypatch):
    """One family, one Grade 3 child: 50,000 owed on 2026-27 and the 1,65,000 2027-28 year."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["old"] = a_copied_year(c, s)
        s["family"] = fee_rows.a_family(c, s)
        s["kid"] = fee_rows.a_child(c, s, s["family"], "G3")
        s["old_line"] = a_line(c, s, s["old"], s["family"], s["kid"], 2, "1st instalment", 50000, OLD_DUE)
        for seq, label, amount, due in [
            (1, "Seat confirmation", 25000, date(2026, 12, 15)),
            (2, "1st instalment", 70000, DUE1),
            (3, "2nd instalment", 70000, date(2027, 11, 20)),
        ]:
            a_line(c, s, s["plan"], s["family"], s["kid"], seq, label, amount, due)
        yield c, s
        c.rollback()


def test_a_payment_clears_last_years_line_before_this_years_advance(school):
    c, s = school
    fee_rows.a_payment(c, s, s["family"], 60000, date(2026, 12, 10))
    assert years(c, s["family"]) == {"2026-27": (50000, 50000, 0), YEAR: (165000, 10000, 155000)}
    assert steps(c, s["family"]) == [
        (OLD_DUE, 50000, 50000),
        (date(2026, 12, 15), 25000, 10000),
        (DUE1, 70000, 0),
        (date(2027, 11, 20), 70000, 0),
    ]


def test_the_years_add_up_to_the_family_account_and_overpayment_is_credit_on_the_last_step(school):
    c, s = school
    fee_rows.a_payment(c, s, s["family"], 220000, date(2026, 12, 10))
    assert years(c, s["family"]) == {"2026-27": (50000, 50000, 0), YEAR: (165000, 170000, -5000)}
    assert steps(c, s["family"])[-1] == (date(2027, 11, 20), 70000, 75000)
    total = c.execute("select balance from fee_account where family_id = %s", (s["family"],)).fetchone()[
        "balance"
    ]
    assert int(total) == -5000


def test_a_reversed_payment_and_a_corrected_line_move_the_split_by_themselves(school):
    c, s = school
    p = fee_rows.a_payment(c, s, s["family"], 60000, date(2026, 12, 10))
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " values (%s, %s, -60000, '2026-12-11', 'transfer', 'UTR', %s, 'typed wrong', 'a test')",
        (s["tenant"], s["family"], p),
    )
    c.execute(
        "select fee_correct_charge(%s, %s, %s, 40000, 'agreed with the office', 'a test')",
        (s["tenant"], s["family"], s["old_line"]),
    )
    fee_rows.a_payment(c, s, s["family"], 45000, date(2026, 12, 12))
    assert years(c, s["family"]) == {"2026-27": (40000, 40000, 0), YEAR: (165000, 5000, 160000)}


def test_a_benefit_dated_alone_comes_off_its_years_earliest_step(school):
    """A benefit on the date of a line nets into that line; one on a date with nothing else is credit for the year,
    taken off its earliest step."""
    c, s = school
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, benefit, label, amount, due_on,"
        " recorded_by) values (%s, %s, %s, %s, 'benefit', 'sibling', 'Sibling benefit', -8250, '2027-01-10', 'a test')",
        (s["tenant"], s["plan"], s["family"], s["kid"]),
    )
    fee_rows.a_payment(c, s, s["family"], 70000, date(2026, 12, 10))
    assert steps(c, s["family"]) == [
        (OLD_DUE, 50000, 50000),
        (date(2026, 12, 15), 16750, 16750),
        (DUE1, 70000, 3250),
        (date(2027, 11, 20), 70000, 0),
    ]
    assert years(c, s["family"])[YEAR] == (156750, 20000, 136750)


def test_pay_in_full_waits_for_last_years_debt(school):
    c, s = school
    fee_rows.a_payment(c, s, s["family"], 156750, DUE1)
    assert ledger.pay_in_full(c, YEAR, by="a test")["not_paid"] == 1
    fee_rows.a_payment(c, s, s["family"], 50000, DUE1)
    counts = ledger.pay_in_full(c, YEAR, by="a test")
    assert (counts["granted"], counts["lines"]) == (1, 1)
    ok, line = ledger.check_pay_in_full(c, s["tenant"])
    assert ok, line


def test_the_year_balance_check_passes_and_is_on_the_fee_checks(school):
    c, s = school
    fee_rows.a_payment(c, s, s["family"], 60000, date(2026, 12, 10))
    assert "year-balance" in check.NAMES
    assert ledger.check_year_balance(c, s["tenant"]) == (
        True,
        "PASS year-balance: 1 families over 2 years, each year's balance from the oldest charge first",
    )


def a_payment_for(c, s, family, amount, paid_on, plan):
    """A payment the office marked for one year (ADR 0161 item 5)."""
    return c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by, plan_id)"
        " values (%s, %s, %s, %s, 'transfer', 'UTR', 'a test', %s) returning id",
        (s["tenant"], family, amount, paid_on, plan),
    ).fetchone()["id"]


def test_a_payment_marked_for_this_year_pays_the_advance_though_last_year_is_owed(school):
    c, s = school
    a_payment_for(c, s, s["family"], 25000, date(2026, 12, 10), s["plan"])
    assert years(c, s["family"]) == {"2026-27": (50000, 0, 50000), YEAR: (165000, 25000, 140000)}


def test_what_a_marked_payment_leaves_over_goes_to_the_oldest_charge(school):
    c, s = school
    a_payment_for(c, s, s["family"], 5000, date(2026, 12, 10), s["old"])
    fee_rows.a_payment(c, s, s["family"], 10000, date(2026, 12, 10))
    a_payment_for(c, s, s["family"], 200000, date(2026, 12, 11), s["plan"])
    settled = {"2026-27": (50000, 50000, 0), YEAR: (165000, 165000, 0)}
    assert years(c, s["family"]) == settled
    marked = a_payment_for(c, s, s["family"], 1000, date(2026, 12, 12), s["old"])
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " values (%s, %s, -1000, '2026-12-13', 'transfer', 'UTR', %s, 'typed wrong', 'a test')",
        (s["tenant"], s["family"], marked),
    )
    assert years(c, s["family"]) == settled


def test_pay_in_full_counts_a_payment_marked_for_the_year(school):
    c, s = school
    a_payment_for(c, s, s["family"], 156750, DUE1, s["plan"])
    counts = ledger.pay_in_full(c, YEAR, by="a test")
    assert (counts["granted"], counts["not_paid"]) == (1, 0)
    assert ledger.check_pay_in_full(c, s["tenant"])[0]
