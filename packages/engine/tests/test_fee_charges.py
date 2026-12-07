"""`engine fees raise 2027-28` on a school of its own (#1049, ADR 0144): two brothers and sisters charged as the fee sheet
says, the sibling benefit on the younger; a second run adds nothing; a dry run writes nothing; a new joiner's one-time
fees; a December joiner's part-year fee; the four checks pass. Every person is made up; rolled back."""

import os
from datetime import date

import pytest

from engine.core import db
from engine.fees import charges
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

YEAR = fee_rows.YEAR


@pytest.fixture
def school(monkeypatch):
    """Arjun (Grade 3, born 2018) and Riya (K2, born 2021), one family, both continuing."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        fam = fee_rows.a_family(c, s)
        s["family"] = fam
        s["arjun"] = fee_rows.a_child(c, s, fam, "G3", birthday=date(2018, 5, 1), first="Arjun")
        s["riya"] = fee_rows.a_child(c, s, fam, "K2", birthday=date(2021, 3, 1), first="Riya")
        yield c, s
        c.rollback()


def _amounts(c, child):
    return [(x["label"], x["amount"], x["due_on"]) for x in fee_rows.lines(c, child)]


def test_brothers_and_sisters_are_charged_and_the_younger_gets_the_sibling_benefit(school):
    c, s = school
    counts = charges.raise_year(c, YEAR, by="a test")
    assert (counts["children"], counts["charged"], counts["lines"], counts["siblings"]) == (2, 2, 7, 1)
    assert counts["owed"] == 165000 + 130000 - 6500
    assert _amounts(c, s["arjun"]) == [
        ("Seat confirmation", 25000, date(2026, 12, 15)),
        ("1st instalment", 70000, date(2027, 3, 20)),
        ("2nd instalment", 70000, date(2027, 11, 20)),
    ]
    assert _amounts(c, s["riya"])[-1] == ("Sibling benefit", -6500, date(2027, 11, 20))
    assert [x["benefit"] for x in fee_rows.lines(c, s["riya"])] == [None, None, None, "sibling"]


def test_a_second_run_adds_nothing(school):
    c, s = school
    charges.raise_year(c, YEAR, by="a test")
    again = charges.raise_year(c, YEAR, by="a test")
    assert (again["charged"], again["already"], again["lines"], again["siblings"]) == (0, 2, 0, 0)
    assert len(fee_rows.lines(c, s["riya"])) == 4


def test_a_dry_run_writes_nothing(school):
    c, s = school
    counts = charges.raise_year(c, YEAR, by="a test", dry_run=True)
    assert counts["charged"] == 2
    assert fee_rows.lines(c, s["arjun"]) == []


def test_a_new_joiner_pays_the_one_time_fees_once_and_a_december_joiner_the_part_year_fee(school):
    c, s = school
    fam = fee_rows.a_family(c, s)
    new = fee_rows.a_child(c, s, fam, "G1", intake="new", joined_on=date(2027, 12, 1), first="Kabir")
    charges.raise_year(c, YEAR, by="a test")
    got = fee_rows.lines(c, new)
    assert [x["one_time_code"] for x in got if x["kind"] == "one_time"] == ["registration", "admission"]
    assert sum(x["amount"] for x in got) == 86000
    assert sum(x["amount"] for x in got if x["kind"] == "instalment") == 75000


def test_the_four_checks_pass_on_a_raised_year(school):
    c, s = school
    fee_rows.a_child(
        c, s, fee_rows.a_family(c, s), "G1", intake="new", joined_on=date(2027, 12, 1), first="Kabir"
    )
    charges.raise_year(c, YEAR, by="a test")
    t = s["tenant"]
    assert charges.check_one_time(c, t)[0] and charges.check_one_time(c, t)[1].startswith(
        "PASS one-time-once:"
    )
    assert charges.check_sibling(c, t)[1].startswith("PASS sibling-younger:")
    assert charges.check_cap(c, t)[1].startswith("PASS benefit-cap:")
    assert charges.check_part_year(c, t)[1].startswith("PASS part-year:")


def test_no_school_year_of_that_label_is_refused(school, monkeypatch):
    c, _ = school
    slug = "f2-no-year"  # a school with its fee plan (seeded on creation) but no 2027-28 school year yet
    c.execute("insert into tenant (slug, name) values (%s, 'F2 no year')", (slug,))
    monkeypatch.setenv("TENANT_SLUG", slug)
    with pytest.raises(RuntimeError, match="no school year 2027-28"):
        charges.raise_year(c, YEAR, by="a test")
