"""Message templates (ADR 0258, Nimish 18 Dec 2026: every message the system sends has a template the school can see
and edit). The seeded templates say today's words exactly; an edit is the school's and a load never writes over it; an
edit that drops what the message needs, or names something it cannot fill, is refused."""

from datetime import date
from decimal import Decimal

import pytest

from engine.core import db, settings, templates
from engine.fees import remind

KEYS = ("fee_receipt.email", "fee_receipt.whatsapp", "fee_reminder.whatsapp", "fee_invoice.whatsapp")


def test_a_placeholder_is_filled_and_a_line_holding_only_an_empty_one_is_left_out():
    text = "Hello {parent},\n{pay_line}\nBye {unknown}"
    assert templates.fill(text, {"parent": "Meera", "pay_line": ""}) == "Hello Meera,\nBye {unknown}"
    assert (
        templates.fill(text, {"parent": "Meera", "pay_line": "Pay: x"})
        == "Hello Meera,\nPay: x\nBye {unknown}"
    )


@pytest.mark.parametrize("key", KEYS)
def test_every_seeded_template_is_kept_once_and_names_only_what_it_fills(key):
    rows = [r for r in settings.seed("config.json", "config") if r["key"] == templates.PREFIX + key]
    assert len(rows) == 1 and rows[0].get("seed_once") is True
    t = rows[0]["value"]
    assert templates.problems(t, t.get("subject"), t["body"]) == []
    assert set(t["sample"]) == set(t["fills"])


def test_the_seeded_reminder_says_the_words_the_office_sent_before_templates():
    lines = [remind.Line("Arjun", "1st instalment", Decimal(75000), date(2026, 6, 15))]
    assert remind.message("Meera", ["Arjun"], lines, Decimal(75000), "https://x/pay/t") == "\n".join(
        [
            "Hello Meera,",
            "Greetings from Cornerstone School. This is a gentle reminder about the fees for Arjun.",
            "",
            "- Arjun: 1st instalment ₹75,000",
            "- Balance due: ₹75,000",
            "- Due date: 15 Jun 2026",
            "",
            "Please pay the balance at the earliest. If anything is unclear or you need help, just reply here and we "
            "will be glad to help.",
            "Pay here by UPI or bank transfer: https://x/pay/t",
            "Warm regards,",
            "Cornerstone School office",
        ]
    )
    assert "Pay here" not in remind.message("Meera", ["Arjun"], lines, Decimal(75000))


def test_the_seeded_receipt_email_says_the_words_it_said_before_templates():
    t = templates.seeded("fee_receipt.email")
    values = {
        "first": "Meera",
        "receipt": "CS/1",
        "amount": "₹5",
        "when": "received on 1 Dec 2026",
        "school": "CS",
    }
    assert templates.render(t, values) == (
        "Fee receipt CS/1 · CS",
        "Dear Meera,\n\nThank you. Please find attached receipt CS/1 for ₹5, received on 1 Dec 2026.\n\nWarm regards,\nCS\n",
    )


def test_an_edit_that_drops_what_is_needed_or_names_what_cannot_be_filled_is_refused():
    t = templates.seeded("fee_receipt.email")
    said = templates.problems(t, "", "Dear {first}, your {child} paid {amount}.")
    assert "{child} is not something this message can fill in." in said
    assert "Keep {receipt}: the message needs it." in said
    assert "Give the email a subject." in said


def test_the_school_s_edit_is_what_a_sender_reads_and_a_load_never_writes_over_it():
    with db.connect() as c:
        t = db.one(c, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        settings.load_config(c, t)
        mine = {**templates.seeded("fee_receipt.email"), "subject": "Receipt {receipt}"}
        settings.put(c, templates.PREFIX + "fee_receipt.email", mine, tenant=t)
        settings.load_config(c, t)
        assert templates.get(c, "fee_receipt.email", t)["subject"] == "Receipt {receipt}"
        c.rollback()
