"""SO-care, the engine's side (ADRs 0157, 0159; engine/fees/care.py): the office's month of daycare bookings, one row per
child, and the live checks of the care money rules. Bookings, charges and claims are made only through the database's
own functions (care_book, pii.parent_claim_payment, payment_claim_decide). Every person is made up; rolled back."""

import json
import os
from datetime import date, time
from decimal import Decimal

import pytest
from typer.testing import CliRunner

from engine.core import db
from engine.fees import care, check, cli
from tests import fee_rows

needs_db = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

DEC = date(2026, 12, 1)
JAN = date(2027, 1, 1)
OLD = date(2020, 6, 15)  # over 36 months in January 2027: Rs 2,000 a month per daily hour


def slots(*days):
    return [
        {"weekday": d, "starts_at": time.fromisoformat(a), "ends_at": time.fromisoformat(b)}
        for d, a, b in days
    ]


# Riya's January (the drawing): Mon, Wed, Fri 1:30-5:30; Tue, Thu 1:30-3:00 and 4:00-5:30 around Taekwondo
RIYA = slots(
    (1, "13:30", "17:30"),
    (2, "13:30", "15:00"),
    (2, "16:00", "17:30"),
    (3, "13:30", "17:30"),
    (4, "13:30", "15:00"),
    (4, "16:00", "17:30"),
    (5, "13:30", "17:30"),
)
KABIR = slots(*[(d, "09:30", "18:00") for d in range(1, 6)])  # 8.5 h a day


@pytest.mark.parametrize(
    ("week", "text"),
    [
        (RIYA, "Mon–Fri 1:30–5:30, Tue/Thu break 3–4"),
        (KABIR, "Mon–Fri 9:30–6"),
        (slots((1, "09:00", "13:00"), (3, "09:00", "13:00"), (5, "09:00", "12:00")), "Mon/Wed 9–1, Fri 9–12"),
        ([], ""),
    ],
)
def test_the_week_reads_as_the_office_says_it(week, text):
    assert care.week_text(week) == text


def _json(week):
    return json.dumps(
        [
            {
                **s,
                "starts_at": s["starts_at"].isoformat("minutes"),
                "ends_at": s["ends_at"].isoformat("minutes"),
            }
            for s in week
        ]
    )


def book(c, s, kid, month, week):
    return c.execute(
        "select care_book(%s, %s, %s, %s, %s::jsonb, 'a test', true) as id",
        (s["tenant"], kid, s["neev"], month, _json(week)),
    ).fetchone()["id"]


def a_parent(c, s, family):
    return c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
        (s["tenant"], family),
    ).fetchone()["id"]


def claim(c, parent, amount, ref="435912887104"):
    return c.execute(
        "select pii.parent_claim_payment(%s, %s, date '2026-12-20', %s, gen_random_uuid()) as id",
        (parent, amount, ref),
    ).fetchone()["id"]


def decide(c, s, claim_id, accept, reason=None):
    return c.execute(
        "select payment_claim_decide(%s, %s, %s, null, %s, 'the office') as id",
        (s["tenant"], claim_id, accept, reason),
    ).fetchone()["id"]


@pytest.fixture
def school(monkeypatch):
    """A school of its own with a fee plan over December 2026 and January 2027, and three families of one child each:
    Riya, Kabir and Meera (made up)."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        c.execute(
            "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent,"
            " benefit_cap, late_fee_per_day, referral_amount, switching_months, match_days, rules)"
            " values (%s, 'care test', %s, '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied')",
            (s["tenant"], DEC),
        )
        for name in ("riya", "kabir", "meera"):
            fam = fee_rows.a_family(c, s)
            s[name] = fee_rows.a_child(c, s, fam, "N", birthday=OLD, first=name.title())
            s[f"{name}_family"] = fam
            s[f"{name}_parent"] = a_parent(c, s, fam)
        yield c, s
        c.rollback()


@needs_db
def test_a_month_is_one_row_per_child_with_the_standing_version(school):
    c, s = school
    book(c, s, s["riya"], JAN, KABIR)
    book(c, s, s["riya"], JAN, RIYA)  # a change: the standing version is the second
    book(c, s, s["kabir"], JAN, KABIR)
    got = care.month(c, s["tenant"], JAN)
    assert got["month"] == "2027-01"
    rows = {r["child_id"]: r for r in got["rows"]}
    assert set(rows) == {str(s["riya"]), str(s["kabir"])}
    riya, kabir = rows[str(s["riya"])], rows[str(s["kabir"])]
    assert (riya["campus"], riya["week"], riya["hours_a_day"], riya["fee"]) == (
        "Neev",
        "Mon–Fri 1:30–5:30, Tue/Thu break 3–4",
        Decimal("3.60"),
        Decimal("7200"),
    )
    assert (kabir["hours_a_day"], kabir["fee"]) == (Decimal("8.50"), Decimal("17000"))
    assert [r["child_id"] for r in got["rows"]] == sorted(rows)  # one campus: by child id


@needs_db
def test_paid_checking_and_not_paid(school):
    c, s = school
    for kid in ("riya", "kabir", "meera"):
        book(c, s, s[kid], JAN, RIYA)
    fee_rows.a_payment(c, s, s["riya_family"], 7200, date(2026, 12, 20))
    claim(c, s["kabir_parent"], 7200)  # submitted: the office has not checked it
    got = {r["child_id"]: r["payment"] for r in care.month(c, s["tenant"], JAN)["rows"]}
    assert got == {str(s["riya"]): "Paid", str(s["kabir"]): "Checking", str(s["meera"]): "Not paid"}


@needs_db
def test_a_child_booked_last_month_and_not_this_one_is_not_rebooked(school):
    c, s = school
    for kid in ("riya", "kabir", "meera"):
        book(c, s, s[kid], DEC, RIYA)
    book(c, s, s["riya"], JAN, RIYA)
    book(c, s, s["kabir"], JAN, RIYA)
    book(c, s, s["kabir"], JAN, [])  # cancelled
    got = care.month(c, s["tenant"], JAN)
    assert [r["child_id"] for r in got["rows"]] == [str(s["riya"])]
    assert got["not_rebooked"] == sorted([str(s["kabir"]), str(s["meera"])])


@needs_db
def test_the_care_checks_pass_when_the_rules_hold_and_fail_on_an_empty_school(school):
    c, s = school
    assert check.CHECKS["care-charged"](c, s["tenant"]) == (
        False,
        "FAIL care-charged: no daycare booking yet",
    )
    assert check.CHECKS["claims-paid-once"](c, s["tenant"]) == (
        False,
        "FAIL claims-paid-once: no claim decided yet",
    )
    book(c, s, s["riya"], JAN, KABIR)
    book(c, s, s["riya"], JAN, RIYA)
    book(c, s, s["kabir"], JAN, RIYA)
    book(c, s, s["kabir"], JAN, [])
    decide(c, s, claim(c, s["riya_parent"], 7200), True)
    decide(
        c, s, claim(c, s["kabir_parent"], 100, ref="WRONG1"), False, reason="No such payment reached the bank"
    )
    claim(c, s["meera_parent"], 50)
    ok, line = check.CHECKS["care-charged"](c, s["tenant"])
    assert ok, line
    assert line == "PASS care-charged: 1 bookings each charged its fee once, 1 cancelled with none"
    ok, line = check.CHECKS["claims-paid-once"](c, s["tenant"])
    assert ok, line
    assert line == "PASS claims-paid-once: 1 accepted claims each one payment, 1 rejected, 1 waiting"


@needs_db
def test_a_second_live_charge_on_a_booking_fails_the_check(school):
    c, s = school
    version = book(c, s, s["riya"], JAN, RIYA)
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on,"
        " recorded_by, care_booking_id, service_month) select tenant_id, plan_id, family_id, child_id, kind, service,"
        " label, amount, due_on, 'a test', care_booking_id, service_month from fee_charge where care_booking_id = %s",
        (version,),
    )
    assert check.CHECKS["care-charged"](c, s["tenant"]) == (
        False,
        "FAIL care-charged: 1 of 1 child-months charged wrong",
    )


class _Same:
    def __init__(self, c):
        self.c = c

    def __enter__(self):
        return self.c

    def __exit__(self, *a):
        return False


@needs_db
def test_the_command_prints_counts_and_never_a_name(school, monkeypatch):
    c, s = school
    book(c, s, s["riya"], DEC, RIYA)
    book(c, s, s["kabir"], DEC, RIYA)
    book(c, s, s["kabir"], JAN, RIYA)
    fee_rows.a_payment(c, s, s["kabir_family"], 50000, date(2026, 12, 20))
    monkeypatch.setattr(cli.db, "connect", lambda *a, **k: _Same(c))
    res = CliRunner().invoke(cli.fees_app, ["care", "2027-01"])
    assert res.exit_code == 0, res.output
    assert res.output.splitlines() == [
        "  booked: 1",
        "  paid: 1",
        "  checking: 0",
        "  not paid: 0",
        "  not rebooked: 1",
    ]
    bad = CliRunner().invoke(cli.fees_app, ["care", "January"])
    assert bad.exit_code == 2 and "a month is YYYY-MM, like 2027-01" in bad.output


@needs_db
def test_the_route_gives_the_month_to_a_member_of_staff(school, monkeypatch):
    from fastapi.testclient import TestClient

    from engine.api import deps
    from engine.api.app import app
    from tests import rows

    c, s = school
    _, email = rows.a_member_of_staff(c)
    book(c, s, s["riya"], JAN, RIYA)
    monkeypatch.setenv("ENGINE_KEY", "k")
    app.dependency_overrides[deps.get_conn] = lambda: c
    try:
        with TestClient(app, headers={"X-Engine-Key": "k"}) as client:
            got = client.get("/fees/care/2027-01", params={"actor": email})
            assert got.status_code == 200, got.text
            body = got.json()
            assert [r["child_id"] for r in body["rows"]] == [str(s["riya"])]
            assert body["rows"][0]["payment"] == "Not paid"
            assert "Riya" not in got.text
    finally:
        app.dependency_overrides.clear()


@needs_db
def test_care_carry_is_a_dry_run_without_load_and_books_with_it(school, monkeypatch):
    # ADR 0173 item 4: `engine fees care-carry <month> [--load]`; counts only, never a name
    c, s = school
    book(c, s, s["riya"], DEC, RIYA)
    book(c, s, s["kabir"], DEC, RIYA)
    book(c, s, s["kabir"], JAN, [])  # a cancellation is a reply
    monkeypatch.setattr(cli.db, "connect", lambda *a, **k: _Same(c))
    jan = "select count(*) as n from care_booking where month = %s and status = 'booked'"
    dry = CliRunner().invoke(cli.fees_app, ["care-carry", "2027-01"])
    assert dry.exit_code == 0, dry.output
    assert dry.output.splitlines()[0] == "  carried: 1"
    assert "Riya" not in dry.output
    assert c.execute(jan, (JAN,)).fetchone()["n"] == 0
    load = CliRunner().invoke(cli.fees_app, ["care-carry", "2027-01", "--load"])
    assert load.exit_code == 0, load.output
    assert load.output.splitlines()[0] == "  carried: 1"
    assert c.execute(jan, (JAN,)).fetchone()["n"] == 1
    bad = CliRunner().invoke(cli.fees_app, ["care-carry", "January"])
    assert bad.exit_code == 2 and "a month is YYYY-MM, like 2027-01" in bad.output
