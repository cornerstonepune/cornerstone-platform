"""`fees.reprice.child` (ADR 0178): the office corrects a child's next-year grade and the year's fee follows it: the old
lines and the family's sibling benefit are reversed, the family is raised again at the new grade, payments untouched;
a grade with no fee or a blank reason is refused with nothing saved; an uncharged year only moves the programme.
Every person is made up; rolled back."""

import os
from datetime import date
from decimal import Decimal

import pytest

from engine.core import db
from engine.fees import charges, plan, reprice
from tests import fee_rows
from tests.fee_rows import YEAR

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def school(monkeypatch):
    """Arjun (Grade 3, born 2018) and Riya (K2, born 2021), one family, both continuing in 2027-28."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        fam = fee_rows.a_family(c, s)
        s["family"] = fam
        s["arjun"] = fee_rows.a_child(c, s, fam, "G3", birthday=date(2018, 5, 1), first="Arjun")
        s["riya"] = fee_rows.a_child(c, s, fam, "K2", birthday=date(2021, 3, 1), first="Riya")
        yield c, s
        c.rollback()


def _live(c, family, plan_id):
    return c.execute(
        "select coalesce(sum(c.amount), 0) as n from fee_charge c where c.family_id = %s and c.plan_id = %s"
        + charges.LIVE,
        (family, plan_id),
    ).fetchone()["n"]


def _live_lines(c, child, plan_id):
    return sorted(
        (x["label"], x["amount"])
        for x in c.execute(
            "select c.label, c.amount from fee_charge c where c.child_id = %s and c.plan_id = %s"
            + charges.LIVE,
            (child, plan_id),
        ).fetchall()
    )


def _programme(c, child):
    return c.execute(
        "select yp.grade_code, yp.set_by, yp.note from year_programme yp join academic_year y on y.id = yp.academic_year_id"
        " where yp.child_id = %s and y.label = %s",
        (child, YEAR),
    ).fetchone()


def _fee(c, s, grade):
    return plan.annual_fee(plan.load(c, s["tenant"], YEAR), grade, None)


def test_a_charged_child_moved_to_another_grade_is_repriced_with_the_sibling_benefit_afresh(school):
    c, s = school
    charges.raise_year(c, YEAR, by="a test")
    before = _live(c, s["family"], s["plan"])
    assert before == Decimal(165000 + 130000 - 6500)
    paid = fee_rows.a_payment(c, s, s["family"], 25000, date(2026, 12, 10))
    got = reprice.child(
        c,
        s["riya"],
        YEAR,
        "G1",
        campus=s["gurukul"],
        daycare=False,
        by="office@test",
        why="stays a year less",
    )
    g1 = _fee(c, s, "G1")
    benefit = plan.benefit(g1, plan.load(c, s["tenant"], YEAR).sibling_percent)
    assert got["repriced"] is True and got["before"] == before
    assert got["after"] == _live(c, s["family"], s["plan"]) == Decimal(165000) + g1 - benefit
    riya = _live_lines(c, s["riya"], s["plan"])
    assert sum(a for _, a in riya) == g1 - benefit and ("Sibling benefit", -benefit) in riya
    assert sum(a for _, a in _live_lines(c, s["arjun"], s["plan"])) == 165000  # the eldest keeps the full fee
    reversals = c.execute(
        "select note from fee_charge where family_id = %s and kind = 'reversal'", (s["family"],)
    ).fetchall()
    assert len(reversals) == 4 and all(r["note"] == "grade K2 → G1: stays a year less" for r in reversals)
    assert c.execute("select count(*) as n from fee_payment where id = %s", (paid,)).fetchone()["n"] == 1
    p = _programme(c, s["riya"])
    assert (p["grade_code"], p["set_by"], p["note"]) == ("G1", "office", "stays a year less")


def test_a_year_not_charged_yet_only_moves_the_programme(school):
    c, s = school
    got = reprice.child(
        c, s["riya"], YEAR, "G1", campus=s["gurukul"], daycare=False, by="office@test", why="x"
    )
    assert (got["repriced"], got["before"], got["after"]) == (False, 0, 0)
    assert _programme(c, s["riya"])["grade_code"] == "G1"
    assert (
        c.execute("select count(*) as n from fee_charge where family_id = %s", (s["family"],)).fetchone()["n"]
        == 0
    )


def test_the_same_grade_changes_nothing(school):
    c, s = school
    charges.raise_year(c, YEAR, by="a test")
    n = c.execute("select count(*) as n from fee_charge where family_id = %s", (s["family"],)).fetchone()["n"]
    got = reprice.child(
        c, s["riya"], YEAR, "K2", campus=s["gurukul"], daycare=False, by="office@test", why="x"
    )
    assert got["repriced"] is False and got["before"] == got["after"]
    assert (
        c.execute("select count(*) as n from fee_charge where family_id = %s", (s["family"],)).fetchone()["n"]
        == n
    )


def test_a_grade_with_no_fee_or_a_blank_reason_is_refused_and_nothing_is_saved(school):
    c, s = school
    charges.raise_year(c, YEAR, by="a test")
    before = _live(c, s["family"], s["plan"])
    no_fee = next(
        r["code"]
        for r in c.execute(
            "select code from grade where tenant_id = %s order by ord", (s["tenant"],)
        ).fetchall()
        if _fee(c, s, r["code"]) is None
    )
    with pytest.raises(ValueError, match="There is no 2027-28 fee for"):
        reprice.child(
            c, s["riya"], YEAR, no_fee, campus=s["gurukul"], daycare=False, by="office@test", why="x"
        )
    with pytest.raises(ValueError, match="Say the reason"):
        reprice.child(
            c, s["riya"], YEAR, "G1", campus=s["gurukul"], daycare=False, by="office@test", why="  "
        )
    assert _live(c, s["family"], s["plan"]) == before
    assert _programme(c, s["riya"])["grade_code"] == "K2"
    assert (
        c.execute(
            "select count(*) as n from fee_charge where kind = 'reversal' and family_id = %s", (s["family"],)
        ).fetchone()["n"]
        == 0
    )


def test_a_child_with_no_programme_that_year_is_not_found(school):
    c, s = school
    stranger = c.execute(
        "insert into child (tenant_id, band) values (%s, 'K2') returning id", (s["tenant"],)
    ).fetchone()["id"]
    with pytest.raises(LookupError):
        reprice.child(c, stranger, YEAR, "G1", campus=s["gurukul"], daycare=False, by="office@test", why="x")


def _line(c, s, child, kind, label, amount, **extra):
    cols = {"benefit": None, "service": None, "note": None, **extra}
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, benefit, service, label, amount, due_on,"
        " note, recorded_by) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, '2027-01-10', %s, 'a test')",
        (
            s["tenant"],
            s["plan"],
            s["family"],
            child,
            kind,
            cols["benefit"],
            cols["service"],
            label,
            amount,
            cols["note"],
        ),
    )


def test_late_fees_other_benefits_and_service_lines_are_kept(school):
    c, s = school
    charges.raise_year(c, YEAR, by="a test")
    _line(c, s, s["riya"], "late_fee", "Late fee", 500, note="paid late")
    _line(c, s, s["riya"], "benefit", "Referral benefit", -2000, benefit="referral", note="referred a family")
    _line(c, s, s["riya"], "service", "Transport January", 2500, service="transport")
    reprice.child(c, s["riya"], YEAR, "G1", campus=s["gurukul"], daycare=False, by="office@test", why="x")
    riya = _live_lines(c, s["riya"], s["plan"])
    for kept in (("Late fee", 500), ("Referral benefit", -2000), ("Transport January", 2500)):
        assert kept in riya


def test_a_family_that_paid_the_year_in_full_is_refused_and_nothing_is_saved(school):
    c, s = school
    charges.raise_year(c, YEAR, by="a test")
    _line(c, s, s["arjun"], "benefit", "Pay-in-full benefit", -1000, benefit="pay_in_full")
    before = _live(c, s["family"], s["plan"])
    with pytest.raises(ValueError, match="paid the year in full"):
        reprice.child(c, s["riya"], YEAR, "G1", campus=s["gurukul"], daycare=False, by="office@test", why="x")
    assert _live(c, s["family"], s["plan"]) == before
    assert _programme(c, s["riya"])["grade_code"] == "K2"


def test_an_uncharged_child_may_move_to_a_grade_with_no_fee(school):
    c, s = school
    no_fee = next(
        r["code"]
        for r in c.execute(
            "select code from grade where tenant_id = %s order by ord", (s["tenant"],)
        ).fetchall()
        if _fee(c, s, r["code"]) is None
    )
    got = reprice.child(
        c, s["riya"], YEAR, no_fee, campus=s["gurukul"], daycare=False, by="office@test", why="x"
    )
    assert got["repriced"] is False and _programme(c, s["riya"])["grade_code"] == no_fee
