"""Hidden twin of tests/test_fee_remind.py (ADR 0158): privacy and money."""

import os
from datetime import date
from decimal import Decimal

import pytest
from typer.testing import CliRunner

from engine.fees import cli, remind
from tests import fee_rows
from tests import test_fee_remind as visible

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

school = visible.school  # the visible tests' fixture


class _Same:
    def __init__(self, c):
        self.c = c

    def __enter__(self):
        return self.c

    def __exit__(self, *a):
        return False


def test_the_command_writes_the_page_and_prints_counts_never_a_name_or_phone(school, tmp_path, monkeypatch):
    c, _ = school
    monkeypatch.setattr(cli.db, "connect", lambda *a, **k: _Same(c))
    out = tmp_path / "list.html"
    res = CliRunner().invoke(cli.fees_app, ["remind", "--out", str(out)])
    assert res.exit_code == 0, res.output
    assert "messages: 2" in res.output
    for secret in ("Meera", "Raj", "Arjun", "98765"):
        assert secret not in res.output
    assert "Meera" in out.read_text(encoding="utf-8")


def test_another_family_or_school_is_never_in_a_message(school, monkeypatch):
    c, s = school
    other = fee_rows.a_family(c, s)
    kid = fee_rows.a_child(c, s, other, "G1", first="Kabir")
    visible._charge(c, s, other, kid, "1st instalment", 50000, date(2026, 6, 15))
    visible._parent(c, s, other, "Sunita", "9876500003")
    items, counts = remind.reminders(c, by="a test")
    assert counts["messages"] == 3
    for r in items:
        mine = r.family_id == str(s["family"])
        assert ("Kabir" in r.text) != mine and ("Arjun" in r.text) == mine
        assert (r.phone == "9876500003") != mine
    fee_rows.a_fee_school(c, monkeypatch)  # the engine now works for an empty school
    assert remind.reminders(c, by="a test")[0] == []


def test_the_message_never_says_teacher_and_writes_nothing(school):
    c, s = school
    before = c.execute(
        "select count(*) as n from fee_charge where family_id = %s", (s["family"],)
    ).fetchone()["n"]
    items, _ = remind.reminders(c, by="a test")
    assert all("teacher" not in r.text.lower() for r in items)
    assert (
        c.execute("select count(*) as n from fee_charge where family_id = %s", (s["family"],)).fetchone()["n"]
        == before
    )


def test_a_payment_lowers_the_balance_but_is_never_spelled_out(school):
    c, s = school
    fee_rows.a_payment(c, s, s["family"], 5000, date(2026, 11, 1))
    items, _ = remind.reminders(c, by="a test")
    text = items[0].text
    assert "paid" not in text.lower().replace("pay the balance", "")
    assert "- Balance due: ₹70,000" in text and text.startswith(
        "Hello Meera,\nGreetings from Cornerstone School."
    )
    family_line = remind.message(
        "Meera", [], [remind.Line("", "One-time fee", Decimal(11000), date(2026, 11, 30))], Decimal(11000)
    )
    assert (
        "the fees." not in family_line
        and "about your fees." in family_line
        and "\n- One-time fee ₹11,000\n" in family_line
    )
