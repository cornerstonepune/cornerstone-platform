"""`engine fees remind` (ADR 0158): each family's balance due today as one WhatsApp message per parent; a family with an
open fee check is held back; the click-list page. Every person is made up; rolled back."""

import os
from datetime import date
from decimal import Decimal
from urllib.parse import quote

import pytest

from engine.core import db, settings
from engine.fees import remind
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

TODAY = date(2026, 12, 8)


def test_rupees_uses_indian_grouping():
    assert [remind.rupees(Decimal(x)) for x in (1250000, 75000, 500, -6500, 0)] == [
        "₹12,50,000",
        "₹75,000",
        "₹500",
        "-₹6,500",
        "₹0",
    ]


def test_the_message_is_a_gentle_reminder_of_what_is_unpaid():
    lines = [
        remind.Line("Arjun", "1st instalment", Decimal(75000), date(2026, 11, 30)),
        remind.Line("Riya", "Transport 2026-27", Decimal(22200), date(2026, 7, 1)),
    ]
    text = remind.message("Meera", ["Arjun", "Riya"], lines, Decimal(97200))
    assert text == "\n".join(
        [
            "Hello Meera,",
            "Greetings from Cornerstone School. This is a gentle reminder about the fees for Arjun and Riya.",
            "",
            "- Arjun: 1st instalment ₹75,000",
            "- Riya: Transport 2026-27 ₹22,200",
            "- Balance due: ₹97,200",
            "- Due date: 1 Jul 2026",
            "",
            "Please pay the balance at the earliest. If anything is unclear or you need help, just reply here and we "
            "will be glad to help.",
            "Warm regards,",
            "Cornerstone School office",
        ]
    )
    one = remind.message("Meera", ["Arjun"], lines[:1], Decimal(75000))
    assert "the fees for Arjun." in one and "- Due date: 30 Nov 2026" in one


@pytest.fixture
def school(monkeypatch):
    """One family: Arjun Up with 75,000 due in June and 25,000 due next year; two parents with phones."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        monkeypatch.setattr(settings, "school_today", lambda conn: TODAY)
        fam = fee_rows.a_family(c, s)
        s["family"] = fam
        s["arjun"] = fee_rows.a_child(c, s, fam, "G3", first="Arjun")
        _charge(c, s, fam, s["arjun"], "1st instalment", 75000, date(2026, 6, 15))
        _charge(c, s, fam, s["arjun"], "Seat confirmation", 25000, date(2026, 12, 15))
        s["parents"] = [_parent(c, s, fam, "Meera", "9876500001"), _parent(c, s, fam, "Raj", "9876500002")]
        yield c, s
        c.rollback()


def _charge(c, s, fam, child, label, amount, due_on):
    return c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on,"
        " recorded_by) values (%s, %s, %s, %s, 'instalment', 2, %s, %s, %s, 'a test') returning id",
        (s["tenant"], s["plan"], fam, child, label, amount, due_on),
    ).fetchone()["id"]


def _parent(c, s, fam, first, phone):
    """Parents added in one transaction share now(): each is dated by its phone's last digit, so they keep an order."""
    p = c.execute(
        "insert into parent (tenant_id, family_id, relation, created_at) values (%s, %s, 'Mother',"
        " now() + make_interval(secs => %s)) returning id",
        (s["tenant"], fam, int(phone[-1])),
    ).fetchone()["id"]
    c.execute(
        "insert into pii.parent (tenant_id, parent_id, first_name, phone) values (%s, %s, %s, %s)",
        (s["tenant"], p, first, phone),
    )
    return p


def test_each_parent_gets_the_balance_due_today_only(school):
    c, s = school
    fee_rows.a_payment(c, s, s["family"], 5000, date(2026, 11, 1))
    items, counts = remind.reminders(c, by="a test")
    assert (counts["families"], counts["due"], counts["held"], counts["messages"], counts["asked"]) == (
        1,
        1,
        0,
        2,
        70000,
    )
    assert [(r.parent_first_name, r.phone, r.due) for r in items] == [
        ("Meera", "9876500001", Decimal(70000)),
        ("Raj", "9876500002", Decimal(70000)),
    ]
    assert "Seat confirmation" not in items[0].text and "- Balance due: ₹70,000" in items[0].text
    assert items[0].wa_link == "https://wa.me/919876500001?text=" + quote(items[0].text, safe="")


def test_a_family_with_an_open_check_is_held_until_it_is_settled(school):
    c, s = school
    check = c.execute(
        "insert into fee_check (tenant_id, plan_id, family_id, child_id, reason, raised_by)"
        " values (%s, %s, %s, %s, 'red marks say 0 (sheet row 6)', 'a test') returning id",
        (s["tenant"], s["plan"], s["family"], s["arjun"]),
    ).fetchone()["id"]
    items, counts = remind.reminders(c, by="a test")
    assert (items, counts["due"], counts["held"], counts["messages"]) == ([], 1, 1, 0)
    c.execute(
        "update fee_check set settled_at = now(), settled_by = 'karthik', settle_note = 'right' where id = %s",
        (check,),
    )
    assert remind.reminders(c, by="a test")[1]["messages"] == 2


def test_a_reversed_line_is_not_listed_and_nothing_due_sends_nothing(school):
    c, s = school
    line = c.execute(
        "select id from fee_charge where family_id = %s and label = '1st instalment'", (s["family"],)
    ).fetchone()["id"]
    c.execute(
        "select fee_correct_charge(%s, %s, %s, 40000, 'Karthik: part paid', 'karthik')",
        (s["tenant"], s["family"], line),
    )
    items, _ = remind.reminders(c, by="a test")
    assert (
        items[0].due == 40000 and "₹75,000" not in items[0].text and "1st instalment ₹40,000" in items[0].text
    )
    fee_rows.a_payment(c, s, s["family"], 40000, date(2026, 12, 1))
    items, counts = remind.reminders(c, by="a test")
    assert (items, counts["due"]) == ([], 0)


def test_a_family_with_no_phone_is_counted(school):
    c, s = school
    c.execute("update pii.parent set phone = null where parent_id = any(%s)", (s["parents"],))
    items, counts = remind.reminders(c, by="a test")
    assert (items, counts["no_phone"]) == ([], 1)


def test_the_click_list_links_each_parent_and_escapes_text():
    r = remind.Reminder(
        "f", "<Meera>", "9876500001", Decimal(70000), "hi", "https://wa.me/919876500001?text=hi"
    )
    page = remind.click_list([r], TODAY)
    assert "Fee reminders, 8 Dec 2026" in page and "&lt;Meera&gt;" in page and "<Meera>" not in page
    assert 'href="https://wa.me/919876500001?text=hi"' in page and "₹70,000" in page and "<script" not in page
