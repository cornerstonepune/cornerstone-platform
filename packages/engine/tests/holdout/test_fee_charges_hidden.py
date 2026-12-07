"""Hidden (#1049): raising a year's charges where a model fitting the visible tests could go wrong. Money and the
database: reversed lines charged again, no family or no band not charged, an inactive child, a birthday not known, three
children, twins, the run as `app_engine` with every birthday read logged, and each check failing on a planted line."""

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
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["family"] = fee_rows.a_family(c, s)
        yield c, s
        c.rollback()


def _line(c, s, child, kind, amount, label, **kw):
    cols = {"instalment_seq": None, "one_time_code": None, "benefit": None, "note": None, **kw}
    return c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, instalment_seq,"
        " one_time_code, benefit, note, recorded_by) values (%s, %s, %s, %s, %s, %s, %s, '2027-11-20', %s, %s, %s, %s,"
        " 'a test') returning id",
        (s["tenant"], s["plan"], s["family"], child, kind, label, amount, cols["instalment_seq"],
         cols["one_time_code"], cols["benefit"], cols["note"]),
    ).fetchone()["id"]  # fmt: skip


def _reverse_all(c, s, kid, which):
    for x in c.execute(
        f"select id, amount from fee_charge where child_id = %s and {which}", (kid,)
    ).fetchall():
        c.execute(
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note,"
            " recorded_by) values (%s, %s, %s, %s, 'reversal', 'Reversal', %s, '2027-11-20', %s, 'wrong grade', 'a test')",
            (s["tenant"], s["plan"], s["family"], kid, -x["amount"], x["id"]),
        )


def test_a_child_whose_lines_were_all_reversed_is_charged_again(school):
    c, s = school
    kid = fee_rows.a_child(c, s, s["family"], "G2")
    charges.raise_year(c, YEAR, by="a test")
    _reverse_all(c, s, kid, "kind = 'instalment'")
    again = charges.raise_year(c, YEAR, by="a test")
    assert (again["charged"], again["already"]) == (1, 0)
    live = c.execute(
        "select sum(amount) as s from fee_charge f where child_id = %s and kind <> 'reversal'"
        " and not exists (select 1 from fee_charge r where r.reverses = f.id)",
        (kid,),
    ).fetchone()["s"]
    assert live == 165000


def test_no_family_no_band_and_an_inactive_child_are_not_charged(school):
    c, s = school
    alone = fee_rows.a_child(c, s, None, "G1")
    high = fee_rows.a_child(c, s, s["family"], "G6")
    gone = fee_rows.a_child(c, s, s["family"], "G1")
    c.execute("update child set active = false where id = %s", (gone,))
    counts = charges.raise_year(c, YEAR, by="a test")
    assert (counts["children"], counts["charged"], counts["no_family"], counts["no_band"]) == (2, 0, 1, 1)
    assert fee_rows.lines(c, alone) == fee_rows.lines(c, high) == fee_rows.lines(c, gone) == []


def test_a_family_with_a_birthday_not_known_gets_no_sibling_benefit(school):
    c, s = school
    fee_rows.a_child(c, s, s["family"], "G3", birthday=date(2018, 5, 1))
    fee_rows.a_child(c, s, s["family"], "K2")
    counts = charges.raise_year(c, YEAR, by="a test")
    assert (counts["siblings"], counts["sibling_unread"]) == (0, 1)
    assert c.execute("select count(*) as n from fee_charge where benefit = 'sibling'").fetchone()["n"] == 0


def test_three_children_two_sibling_lines_and_never_on_the_eldest(school):
    c, s = school
    eldest = fee_rows.a_child(c, s, s["family"], "G4", birthday=date(2017, 1, 1))
    mid = fee_rows.a_child(c, s, s["family"], "G1", birthday=date(2020, 1, 1))
    young = fee_rows.a_child(c, s, s["family"], "PG", birthday=date(2024, 1, 1))
    charges.raise_year(c, YEAR, by="a test")
    sib = {
        r["child_id"]: r["amount"]
        for r in c.execute("select child_id, amount from fee_charge where benefit = 'sibling'").fetchall()
    }
    assert sib == {mid: -7500, young: -4800}
    assert eldest not in sib


def test_twins_give_one_sibling_line(school):
    c, s = school
    a = fee_rows.a_child(c, s, s["family"], "G1", birthday=date(2020, 2, 2))
    b = fee_rows.a_child(c, s, s["family"], "G1", birthday=date(2020, 2, 2))
    charges.raise_year(c, YEAR, by="a test")
    got = [
        r["child_id"]
        for r in c.execute("select child_id from fee_charge where benefit = 'sibling'").fetchall()
    ]
    assert got == [max(a, b, key=str)]


def test_the_run_as_app_engine_reads_birthdays_only_through_the_logged_door(school):
    c, s = school
    a = fee_rows.a_child(c, s, s["family"], "G3", birthday=date(2018, 5, 1))
    b = fee_rows.a_child(c, s, s["family"], "K2", birthday=date(2021, 3, 1))
    c.execute("set local role app_engine")
    counts = charges.raise_year(c, YEAR, by="hidden-f2-actor")
    c.execute("reset role")
    assert counts["siblings"] == 1
    logged = {
        r["child_id"]
        for r in c.execute(
            "select child_id from access_log where actor = 'hidden-f2-actor' and action = 'read_birthday'"
        ).fetchall()
    }
    assert logged == {a, b}


def test_charging_again_after_a_reversal_never_charges_a_one_time_fee_twice(school):
    c, s = school
    kid = fee_rows.a_child(c, s, s["family"], "N", intake="new")
    charges.raise_year(c, YEAR, by="a test")
    _reverse_all(c, s, kid, "kind = 'instalment'")
    again = charges.raise_year(c, YEAR, by="a test")
    assert again["charged"] == 1
    n = c.execute(
        "select count(*) as n from fee_charge where child_id = %s and kind = 'one_time'", (kid,)
    ).fetchone()["n"]
    assert n == 2  # registration and admission, once each


def test_each_check_fails_on_a_planted_wrong_line(school):
    c, s = school
    old = fee_rows.a_child(c, s, s["family"], "G3", birthday=date(2018, 5, 1))
    young = fee_rows.a_child(c, s, s["family"], "K2", birthday=date(2021, 3, 1))
    charges.raise_year(c, YEAR, by="a test")
    t = s["tenant"]
    _line(c, s, old, "benefit", -100, "Sibling benefit", benefit="sibling")
    assert charges.check_sibling(c, t)[1].startswith("FAIL sibling-younger:")
    _line(c, s, young, "benefit", -5000, "Pay-in-full benefit", benefit="pay_in_full")
    assert charges.check_cap(c, t)[1].startswith("FAIL benefit-cap:")
    _line(c, s, old, "one_time", 1000, "Registration fee", one_time_code="registration")
    assert charges.check_one_time(c, t)[1].startswith("FAIL one-time-once:")
    late = fee_rows.a_child(c, s, s["family"], "G1", joined_on=date(2027, 12, 1), birthday=date(2016, 1, 1))
    _line(c, s, late, "instalment", 150000, "1st instalment", instalment_seq=2)
    assert charges.check_part_year(c, t)[1].startswith("FAIL part-year:")
