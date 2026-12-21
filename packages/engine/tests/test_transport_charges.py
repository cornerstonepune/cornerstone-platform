"""Transport and the office's charges (ADR 0272): the rules the database holds (transport_place_set, transport_charge,
fee_add_charge, year_place) and the monthly run (`care.month_charges`). Every person is made up; rolled back."""

import os
from datetime import date
from decimal import Decimal

import psycopg
import pytest

from engine.core import db
from engine.fees import care
from tests import fee_rows

pytestmark = [
    pytest.mark.core,
    pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)"),
]

JAN = date(2027, 1, 1)
FEB = date(2027, 2, 1)
MAR = date(2027, 3, 1)
THIS = "2026-27"


@pytest.fixture
def school(monkeypatch):
    """A school with an office's year (rules 'copied') from June 2026 to May 2027, and a family."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        c.execute(
            "insert into academic_year (tenant_id, label, starts_on, ends_on) values (%s, %s, '2026-06-01', '2027-05-31')",
            (s["tenant"], THIS),
        )
        if not c.execute(
            "select 1 from fee_plan where tenant_id = %s and year_label = %s", (s["tenant"], THIS)
        ).fetchone():
            c.execute(
                "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent,"
                " benefit_cap, late_fee_per_day, referral_amount, switching_months, match_days, rules)"
                " values (%s, %s, '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied')",
                (s["tenant"], THIS),
            )
        c.execute(
            "update fee_plan set rules = 'copied' where tenant_id = %s and year_label = %s",
            (s["tenant"], THIS),
        )
        s["this_plan"] = c.execute(
            "select id from fee_plan where tenant_id = %s and year_label = %s", (s["tenant"], THIS)
        ).fetchone()["id"]
        s["family"] = fee_rows.a_family(c, s)
        yield c, s
        c.rollback()


def a_route(c, s, name="Baner (test)", fee=6500):
    return c.execute(
        "insert into transport_route (tenant_id, name, stops, monthly_fee, recorded_by)"
        " values (%s, %s, 'Baner, Pashan', %s, 'the office') returning id",
        (s["tenant"], name, fee),
    ).fetchone()["id"]


def sets(c, s, kid, route, month, join=True, stop="Baner gate"):
    return c.execute(
        "select transport_place_set(%s, %s, %s, %s, %s, %s, 'the office') as id",
        (s["tenant"], kid, route, month, join, stop),
    ).fetchone()["id"]


def bus_lines(c, kid):
    return [
        (r["kind"], r["service_month"], r["amount"], r["due_on"])
        for r in c.execute(
            "select kind, service_month, amount, due_on from fee_charge where child_id = %s"
            " and transport_place_id is not null order by service_month, created_at, kind = 'reversal'",
            (kid,),
        ).fetchall()
    ]


def test_signing_up_charges_the_first_month_once_due_the_day_before(school):
    c, s = school
    kid = fee_rows.a_child(c, s, s["family"], "K1")
    route = a_route(c, s)
    first = sets(c, s, kid, route, JAN)
    assert sets(c, s, kid, route, JAN) == first
    assert bus_lines(c, kid) == [("service", JAN, Decimal("6500.00"), date(2026, 12, 31))]
    row = c.execute(
        "select label, service, plan_id from fee_charge where transport_place_id = %s", (first,)
    ).fetchone()
    assert row["label"] == "Transport · Baner (test), January 2027"
    assert (row["service"], row["plan_id"]) == ("transport", s["this_plan"])


def test_the_monthly_run_charges_each_place_once_and_a_dry_run_keeps_nothing(school):
    c, s = school
    kid = fee_rows.a_child(c, s, s["family"], "K1")
    sets(c, s, kid, a_route(c, s), JAN)
    assert care.month_charges(c, s["tenant"], FEB, load=False, by="the run") == (0, 1)
    assert len(bus_lines(c, kid)) == 1
    assert care.month_charges(c, s["tenant"], FEB, load=True, by="the run") == (0, 1)
    assert care.month_charges(c, s["tenant"], FEB, load=True, by="the run") == (0, 0)
    assert [m for _, m, _, _ in bus_lines(c, kid)] == [JAN, FEB]


def test_a_fee_change_applies_to_months_charged_after_it(school):
    c, s = school
    kid = fee_rows.a_child(c, s, s["family"], "K1")
    route = a_route(c, s)
    sets(c, s, kid, route, JAN)
    c.execute("update transport_route set monthly_fee = 7000 where id = %s", (route,))
    care.month_charges(c, s["tenant"], FEB, load=True, by="the run")
    assert [a for _, _, a, _ in bus_lines(c, kid)] == [Decimal("6500.00"), Decimal("7000.00")]


def test_stopping_reverses_months_from_the_stop_and_keeps_earlier_ones(school):
    c, s = school
    kid = fee_rows.a_child(c, s, s["family"], "K1")
    route = a_route(c, s)
    place = sets(c, s, kid, route, JAN)
    for m in (FEB, MAR):
        care.month_charges(c, s["tenant"], m, load=True, by="the run")
    sets(c, s, kid, route, FEB, join=False)
    live = c.execute(
        "select coalesce(sum(amount), 0) as n from fee_charge where transport_place_id = %s", (place,)
    ).fetchone()["n"]
    assert live == Decimal("6500.00")  # January only
    assert (
        c.execute("select to_month from transport_place where id = %s", (place,)).fetchone()["to_month"]
        == JAN
    )
    assert care.month_charges(c, s["tenant"], MAR, load=True, by="the run") == (0, 0)


def test_a_move_to_another_route_ends_the_old_place_the_month_before(school):
    c, s = school
    kid = fee_rows.a_child(c, s, s["family"], "K1")
    old = sets(c, s, kid, a_route(c, s), JAN)
    care.month_charges(c, s["tenant"], FEB, load=True, by="the run")
    new = sets(c, s, kid, a_route(c, s, "Wakad (test)", 8000), FEB)
    assert new != old
    rows = c.execute(
        "select p.from_month, p.to_month, coalesce(sum(f.amount), 0) as live from transport_place p"
        " left join fee_charge f on f.transport_place_id = p.id where p.child_id = %s"
        " group by p.id order by p.from_month",
        (kid,),
    ).fetchall()
    assert [(r["from_month"], r["to_month"], r["live"]) for r in rows] == [
        (JAN, JAN, Decimal("6500.00")),
        (FEB, None, Decimal("8000.00")),
    ]


def test_a_stop_in_the_first_month_cancels_the_place(school):
    c, s = school
    kid = fee_rows.a_child(c, s, s["family"], "K1")
    route = a_route(c, s)
    place = sets(c, s, kid, route, FEB)
    sets(c, s, kid, route, FEB, join=False)
    assert (
        c.execute(
            "select coalesce(sum(amount), 0) as n from fee_charge where transport_place_id = %s", (place,)
        ).fetchone()["n"]
        == 0
    )
    assert care.month_charges(c, s["tenant"], FEB, load=True, by="the run") == (0, 0)


def add(c, s, kid, kind, amount, *, year=THIS, note=None, label=None, due=date(2026, 12, 21)):
    return c.execute(
        "select fee_add_charge(%s, %s, %s, %s, %s, %s, %s, %s, 'the office') as id",
        (s["tenant"], kid, year, kind, amount, due, label, note),
    ).fetchone()["id"]


def test_every_line_of_the_fee_document_is_its_own_kind_of_charge(school):
    c, s = school
    kid = fee_rows.a_child(c, s, s["family"], "K1")
    for kind, amount, note in (
        ("registration", 1000, None),
        ("admission", 10000, None),
        ("seat", 25000, None),
        ("annual_fee", 54000, None),
        ("late_fee", 300, "3 days late"),
        ("referral", 5000, "Referred by a Cornerstone parent"),
    ):
        add(c, s, kid, kind, amount, note=note)
    rows = c.execute(
        "select kind, coalesce(one_time_code, benefit) as what, instalment_seq, label, amount from fee_charge"
        " where child_id = %s and plan_id = %s order by amount desc",
        (kid, s["this_plan"]),
    ).fetchall()
    assert [(r["kind"], r["what"], r["instalment_seq"], r["label"], r["amount"]) for r in rows] == [
        ("instalment", None, 2, "Annual fee", Decimal("54000.00")),
        ("instalment", None, 1, "Seat booking advance", Decimal("25000.00")),
        ("one_time", "admission", None, "Admission fee (one-time)", Decimal("10000.00")),
        ("one_time", "registration", None, "Registration fee", Decimal("1000.00")),
        ("late_fee", None, None, "Late payment fee", Decimal("300.00")),
        ("benefit", "referral", None, "Referral benefit", Decimal("-5000.00")),
    ]


def test_the_office_cannot_add_what_the_rules_forbid(school):
    c, s = school
    kid = fee_rows.a_child(c, s, s["family"], "K1")
    add(c, s, kid, "admission", 10000)
    for kind, amount, year, note, hint in (
        ("admission", 10000, THIS, None, "charge_once"),
        ("late_fee", 100, THIS, None, "charge_note"),
        ("annual_fee", 50000, fee_rows.YEAR, None, "charge_computed"),
        ("annual_fee", 0, THIS, None, "charge_amount"),
        ("uniform", 900, THIS, None, "charge_type"),
    ):
        c.execute("savepoint s")
        with pytest.raises(psycopg.errors.RaiseException) as no:
            add(c, s, kid, kind, amount, year=year, note=note)
        assert no.value.diag.message_hint == hint, kind
        c.execute("rollback to savepoint s")


def test_a_child_is_placed_in_the_offices_year_once_with_a_reason(school):
    c, s = school
    kid = fee_rows.a_child(c, s, s["family"], "K1")
    placed = c.execute(
        "select year_place(%s, %s, %s, 'K1', %s, '2027-01-04', 'Joins 4 January', 'the office') as id",
        (s["tenant"], kid, THIS, s["gurukul"]),
    ).fetchone()["id"]
    row = c.execute(
        "select grade_code, set_by, intake, joined_on from year_programme where id = %s", (placed,)
    ).fetchone()
    assert (row["grade_code"], row["set_by"], row["intake"], row["joined_on"]) == (
        "K1",
        "office",
        "new",
        date(2027, 1, 4),
    )
    for year, on, note, hint in (
        (THIS, "2027-01-04", "again", "place_already"),
        (fee_rows.YEAR, "2027-06-15", "next year", "place_computed"),
        (THIS, "2027-01-04", " ", "place_note"),
    ):
        c.execute("savepoint s")
        with pytest.raises(psycopg.errors.RaiseException) as no:
            c.execute(
                "select year_place(%s, %s, %s, 'K1', %s, %s, %s, 'the office')",
                (s["tenant"], kid, year, s["gurukul"], on, note),
            )
        assert no.value.diag.message_hint == hint, year
        c.execute("rollback to savepoint s")
