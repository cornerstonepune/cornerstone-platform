"""Receipts for payments made before receipts began, and receipt emails (ADR 0252). A brought-forward payment gets one
receipt listing exactly its paid lines, "as per school records", with no date or reference; an older transfer gets its
own date and reference; both in the E series, in order; a reversed payment gets none; a second run adds nothing. A
corrected (reversed) charge no longer pushes a payment onto later lines. Emails go only while the switch is on.
Every person is made up; rolled back."""

import os
from datetime import date

import pymupdf
import pytest

from engine.fees import carry, receipt_pdf, receipts
from tests.fee_rows import a_payment
from tests.test_fee_carry import DUE, YEAR, school  # noqa: F401  (the fixture)
from tests.test_fee_carry import _csv as _owed_csv
from tests.test_fee_carry_paid import _csv, _load

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


class FakeMail:
    configured = True

    def __init__(self):
        self.sent = []

    def send_one(self, to, subject, text, html=None, attachment=None, reply_to=None):
        self.sent.append((to, subject, attachment))
        return None


def _receipts_on(c, s):
    c.execute(
        "insert into config (tenant_id, key, value) values (%s, 'fees.receipts', %s)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (s["tenant"], '{"prefix": "CS", "from": "2026-12-09", "first_number": 1}'),
    )


def _parent(c, s, email):
    p = c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
        (s["tenant"], s["family"]),
    ).fetchone()["id"]
    c.execute(
        "insert into pii.parent (tenant_id, parent_id, first_name, last_name, email, phone)"
        " values (%s, %s, 'Asha', 'Up', %s, '9800000001')",
        (s["tenant"], p, email),
    )
    return p


def _setup(c, s):
    _receipts_on(c, s)
    rows, _ = carry.read(_owed_csv("6,Arjun Up,0,0,0,50000,50000,0,"))
    carry.carry(c, rows, YEAR, DUE, by="a test")
    _load(c, _csv("6,Arjun Up,11000,yes,25000,yes,75000,yes,50000,no", "7,Riya Up,0,no,25000,yes,0,no,0,no"))
    utr = a_payment(c, s, s["family"], 20000, date(2026, 12, 4), ref="S35211956")
    wrong = a_payment(c, s, s["family"], 5000, date(2026, 12, 3), ref="S1")
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " values (%s, %s, -5000, '2026-12-09', 'transfer', 'S1', %s, 'wrong family', 'a test')",
        (s["tenant"], s["family"], wrong),
    )
    return utr, wrong


def test_a_dry_run_lists_in_order_and_writes_nothing(school):  # noqa: F811
    c, s = school
    _setup(c, s)
    counts, problems = receipts.earlier(c, s["tenant"], "a test", write=False)
    assert problems == []
    assert (counts["receipts"], counts["rupees"], counts["from_records"], counts["with_date"]) == (
        2,
        156000,
        1,
        1,
    )
    assert (counts["first"], counts["last"]) == ("CS/26-27/E0001", "CS/26-27/E0002")
    n = c.execute(
        "select count(*) as n from fee_receipt_earlier where tenant_id = %s", (s["tenant"],)
    ).fetchone()["n"]
    assert n == 0


def test_issued_receipts_say_where_the_figures_come_from_and_a_second_run_adds_nothing(school):  # noqa: F811
    c, s = school
    utr, wrong = _setup(c, s)
    counts, _ = receipts.earlier(c, s["tenant"], "a test", write=True)
    assert counts["receipts"] == 2
    got = c.execute(
        "select receipt_no, amount, route, reference, basis, known_by, receipt_applied, status, payment_id"
        " from fee_receipt where family_id = %s order by receipt_no",
        (s["family"],),
    ).fetchall()
    bf, tr = got
    assert (bf["receipt_no"], bf["amount"], bf["basis"], bf["reference"]) == (
        "CS/26-27/E0001",
        136000,
        "school_records",
        None,
    )
    assert bf["known_by"] == date.today()  # the day the load wrote it
    # exactly the paid lines, each with its year; never the red 50,000
    assert sorted((x["label"], x["amount"], x["year"]) for x in bf["receipt_applied"]) == [
        ("1st instalment", 75000, YEAR),
        ("One-time fee", 11000, YEAR),
        ("Seat token", 25000, YEAR),
        ("Seat token", 25000, YEAR),
    ]
    assert (tr["receipt_no"], tr["reference"], tr["basis"], tr["payment_id"]) == (
        "CS/26-27/E0002",
        "S35211956",
        None,
        utr,
    )
    assert [x["label"] for x in tr["receipt_applied"]] == ["2nd instalment"]
    assert wrong not in [g["payment_id"] for g in got]
    again, _ = receipts.earlier(c, s["tenant"], "a test", write=True)
    assert again["receipts"] == 0
    with pytest.raises(Exception, match="(?i)change"):
        c.execute("update fee_receipt_earlier set receipt_no = 'X'")


def test_a_corrected_charge_no_longer_pushes_a_payment_onto_later_lines(school):  # noqa: F811
    c, s = school
    rows, _ = carry.read(_owed_csv("6,Arjun Up,0,0,70000,50000,120000,0,"))
    carry.carry(c, rows, YEAR, DUE, by="a test")
    first = c.execute(
        "select id from fee_charge where child_id = %s and label = '1st instalment'", (s["arjun"],)
    ).fetchone()["id"]
    c.execute(
        "select fee_correct_charge(%s, %s, %s, 60000, 'corrected', 'a test')",
        (s["tenant"], s["family"], first),
    )
    got = c.execute("select internal.receipt_applied(%s, 60000, 0) as a", (s["family"],)).fetchone()["a"]
    assert [(x["label"], x["amount"]) for x in got] == [("1st instalment", 60000)]


def test_the_pdf_says_as_per_school_records_and_emails_wait_for_the_switch(school):  # noqa: F811
    c, s = school
    _setup(c, s)
    receipts.earlier(c, s["tenant"], "a test", write=True)
    par = _parent(c, s, "asha@example.test")
    bf = c.execute(
        "select payment_id from fee_receipt where tenant_id = %s and receipt_no = 'CS/26-27/E0001'",
        (s["tenant"],),
    ).fetchone()["payment_id"]
    r = receipts.receipt(c, bf)
    assert r.mode == receipt_pdf.BASIS_WORDS and r.earlier
    assert any("· Riya" in x.label for x in r.lines)
    text = pymupdf.open(stream=receipt_pdf.pdf(r), filetype="pdf")[0].get_text()
    assert "CS/26-27/E0001" in text and "As per school records" in text and "₹1,36,000.00" in text
    c.execute(
        "insert into fee_receipt_send (tenant_id, payment_id, parent_id, channel, state, asked_by)"
        " values (%s, %s, %s, 'email', 'queued', 'a test')",
        (s["tenant"], bf, par),
    )
    mail = FakeMail()
    assert receipts.tick(c, s["tenant"], mail, commit=False) == {"sent": 0, "failed": 0}
    c.execute(
        "insert into config (tenant_id, key, value) values (%s, 'fees.receipt_email', '{\"on\": true}')"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (s["tenant"],),
    )
    assert receipts.tick(c, s["tenant"], mail, commit=False) == {"sent": 1, "failed": 0}
    to, subject, (name, mime, body) = mail.sent[0]
    assert (to, mime, name) == ("asha@example.test", "application/pdf", "Receipt-CS-26-27-E0001.pdf")
    assert "CS/26-27/E0001" in subject and body.startswith(b"%PDF")
    assert (
        c.execute("select state from fee_receipt_send where payment_id = %s", (bf,)).fetchone()["state"]
        == "sent"
    )
