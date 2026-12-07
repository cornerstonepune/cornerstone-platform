"""The fee reminder reads the split of payments over fee years (#1180, ADR 0161): what is due today is the unpaid
part of the steps due by today, oldest charge first, a payment marked for a year filling that year first; a line whose
step is fully paid is not listed. Every person is made up; rolled back."""

import os
from datetime import date
from decimal import Decimal

import pytest

from engine.core import db, settings
from engine.fees import remind
from tests import fee_rows
from tests.test_fee_remind import TODAY, _charge, _parent
from tests.test_fee_year_account import a_copied_year, a_line

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def school(monkeypatch):
    """Arjun Up: 75,000 due 15 Jun 2026 and 25,000 due 15 Dec 2026 on 2027-28, and 30,000 due 30 Nov 2026 on
    2026-27; one parent with a phone."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        monkeypatch.setattr(settings, "school_today", lambda conn: TODAY)
        fam = s["family"] = fee_rows.a_family(c, s)
        s["arjun"] = fee_rows.a_child(c, s, fam, "G3", first="Arjun")
        s["old"] = a_copied_year(c, s)
        _charge(c, s, fam, s["arjun"], "1st instalment", 75000, date(2026, 6, 15))
        _charge(c, s, fam, s["arjun"], "Seat confirmation", 25000, date(2026, 12, 15))
        a_line(c, s, s["old"], fam, s["arjun"], 3, "2nd instalment 2026-27", 30000, date(2026, 11, 30))
        _parent(c, s, fam, "Meera", "9876500001")
        yield c, s
        c.rollback()


def a_payment_for(c, s, amount, paid_on, plan):
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by, plan_id)"
        " values (%s, %s, %s, %s, 'transfer', 'UTR', 'a test', %s)",
        (s["tenant"], s["family"], amount, paid_on, plan),
    )


def test_a_payment_marked_for_next_years_advance_does_not_lower_what_is_due_today(school):
    c, s = school
    a_payment_for(c, s, 100000, date(2026, 12, 1), s["plan"])
    items, counts = remind.reminders(c, by="a test")
    assert counts["asked"] == 30000
    assert [r.due for r in items] == [Decimal(30000)]
    assert "2nd instalment 2026-27" in items[0].text and "- Balance due: ₹30,000" in items[0].text
    assert "1st instalment ₹" not in items[0].text and "Seat confirmation" not in items[0].text
    assert remind.family(c, str(s["family"]), by="a test")["due"] == Decimal(30000)


def test_a_line_whose_date_is_paid_is_not_listed(school):
    c, s = school
    fee_rows.a_payment(c, s, s["family"], 80000, date(2026, 11, 1))
    items, _ = remind.reminders(c, by="a test")
    assert [r.due for r in items] == [Decimal(25000)]
    assert "2nd instalment 2026-27" in items[0].text and "1st instalment ₹" not in items[0].text


def test_everything_due_paid_sends_nothing(school):
    c, s = school
    fee_rows.a_payment(c, s, s["family"], 105000, date(2026, 11, 1))
    items, counts = remind.reminders(c, by="a test")
    assert items == [] and counts["due"] == 0
    assert remind.family(c, str(s["family"]), by="a test")["state"] == "nothing due"
