"""Hidden (ADR 0178): a copied year is the office's sheet and is never repriced; repricing one family touches no other
family's lines. Made up; rolled back."""

import os
from datetime import date

import pytest

from engine.fees import carry, charges, reprice
from tests import fee_rows
from tests.test_fee_carry import (  # noqa: F401  (copied 2026-27 plan; Arjun G2, Riya K1 that year)
    DUE,
    YEAR,
    school,
)
from tests.test_fee_carry import _csv as owed_csv

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def _count(c, family):
    return c.execute("select count(*) as n from fee_charge where family_id = %s", (family,)).fetchone()["n"]


def test_a_copied_year_only_moves_the_programme(school):  # noqa: F811
    c, s = school
    rows, _ = carry.read(owed_csv("6,Riya Up,0,25000,0,0,25000,0,"))
    carry.carry(c, rows, YEAR, DUE, by="a test")
    n = _count(c, s["family"])
    got = reprice.child(
        c, s["riya"], YEAR, "K2", campus=s["gurukul"], daycare=False, by="office@test", why="x"
    )
    assert got["repriced"] is False and _count(c, s["family"]) == n


def test_another_family_is_untouched(school):  # noqa: F811
    c, s = school
    other = fee_rows.a_family(c, s)
    fee_rows.a_child(c, s, other, "K2", birthday=date(2021, 1, 1), first="Zoya")
    fee_rows.a_child(c, s, other, "G1", birthday=date(2019, 1, 1), first="Kabir")
    charges.raise_year(c, "2027-28", by="a test")
    n = _count(c, other)
    reprice.child(
        c, s["riya"], "2027-28", "G1", campus=s["gurukul"], daycare=False, by="office@test", why="x"
    )
    assert _count(c, other) == n
