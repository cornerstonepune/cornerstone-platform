"""Hidden (ADR 0177): money carried in from the sheet is not a bank movement, so a bank line of the same amount and day
is never proposed against it; and carrying in touches no other school. Made up; rolled back."""

import os
from datetime import date

import pytest

from engine.fees import carry_paid, tally
from tests import fee_bank
from tests.test_fee_carry import YEAR, school  # noqa: F401  (the fixture)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

ON = date(2026, 11, 30)
HEAD = ",".join(carry_paid.COLUMNS)


def test_a_bank_line_is_never_proposed_against_a_carried_payment(school):  # noqa: F811
    c, s = school
    rows, _ = carry_paid.read(HEAD + "\n6,Arjun Up,0,no,25000,yes,0,no,0,no\n")
    carry_paid.carry_paid(c, rows, YEAR, ON, by="a test")
    got = tally.load(
        c, "nov.csv", fee_bank.statement((ON.strftime("%d/%m/%Y"), "25,000.00", "Made up", "")), by="a test"
    )
    assert (got["new"], got["proposed"], got["open"]) == (1, 0, 1)


def test_only_this_schools_children_and_families_are_written(school, monkeypatch):  # noqa: F811
    c, s = school
    before = c.execute(
        "select count(*) as n from fee_payment where tenant_id <> %s", (s["tenant"],)
    ).fetchone()["n"]
    rows, _ = carry_paid.read(
        HEAD + "\n6,Arjun Up,11000,yes,25000,yes,0,no,0,no\n7,Riya Up,0,no,25000,yes,0,no,0,no\n"
    )
    counts, _ = carry_paid.carry_paid(c, rows, YEAR, ON, by="a test")
    assert counts["payments"] == 1
    after = c.execute(
        "select count(*) as n from fee_payment where tenant_id <> %s", (s["tenant"],)
    ).fetchone()["n"]
    assert after == before
    fams = c.execute(
        "select distinct family_id from fee_charge where note like '%%, paid,%%' and tenant_id = %s",
        (s["tenant"],),
    ).fetchall()
    assert [f["family_id"] for f in fams] == [s["family"]]
