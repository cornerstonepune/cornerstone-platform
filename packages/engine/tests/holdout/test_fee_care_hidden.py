"""Hidden twin of tests/test_fee_care.py (ADRs 0157, 0159): money, privacy and access. The payment state is worked out
oldest charge first; a reversed line or a reversed payment never pays; another school never shows; the route refuses a
sign-in not on the staff list; the checks catch a wrong charge and a claim paid to the wrong family."""

import os
from datetime import date

import pytest
from typer.testing import CliRunner

from engine.fees import care, check, cli
from tests import fee_rows
from tests import test_fee_care as visible

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

school = visible.school  # the visible tests' fixture
JAN, DEC = visible.JAN, visible.DEC


def _older(c, s, fam, kid, amount=10000):
    """An instalment due before any daycare line of December or January."""
    return c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on,"
        " recorded_by) values (%s, %s, %s, %s, 'instalment', 2, '2nd instalment', %s, '2026-10-15', 'a test')"
        " returning id",
        (s["tenant"], s["plan"], fam, kid, amount),
    ).fetchone()["id"]


def _state(c, s, kid):
    return {r["child_id"]: r["payment"] for r in care.month(c, s["tenant"], JAN)["rows"]}[str(s[kid])]


def test_payments_cover_the_oldest_charge_first(school):
    c, s = school
    _older(c, s, s["riya_family"], s["riya"])
    visible.book(c, s, s["riya"], JAN, visible.RIYA)
    fee_rows.a_payment(c, s, s["riya_family"], 7200, date(2026, 12, 20))
    assert _state(c, s, "riya") == "Not paid"  # the 7,200 went to the older instalment
    fee_rows.a_payment(c, s, s["riya_family"], 9999, date(2026, 12, 21))
    assert _state(c, s, "riya") == "Not paid"  # one rupee short
    fee_rows.a_payment(c, s, s["riya_family"], 1, date(2026, 12, 22))
    assert _state(c, s, "riya") == "Paid"


def test_a_reversed_line_is_owed_by_no_one_and_a_reversed_payment_pays_nothing(school):
    c, s = school
    older = _older(c, s, s["riya_family"], s["riya"])
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses,"
        " note, recorded_by) values (%s, %s, %s, %s, 'reversal', 'Reversal: 2nd instalment', -10000, '2026-10-15', %s,"
        " 'Charged in error', 'a test')",
        (s["tenant"], s["plan"], s["riya_family"], s["riya"], older),
    )
    visible.book(c, s, s["riya"], JAN, visible.RIYA)
    visible.book(c, s, s["kabir"], JAN, visible.RIYA)
    fee_rows.a_payment(c, s, s["riya_family"], 7200, date(2026, 12, 20))
    bounced = fee_rows.a_payment(c, s, s["kabir_family"], 7200, date(2026, 12, 20))
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " values (%s, %s, -7200, '2026-12-21', 'transfer', 'UTR', %s, 'Returned by the bank', 'a test')",
        (s["tenant"], s["kabir_family"], bounced),
    )
    assert _state(c, s, "riya") == "Paid"
    assert _state(c, s, "kabir") == "Not paid"


def test_a_changed_booking_is_paid_against_its_new_fee_and_a_decided_claim_is_not_checking(school):
    c, s = school
    visible.book(c, s, s["riya"], JAN, visible.RIYA)  # 7,200
    fee_rows.a_payment(c, s, s["riya_family"], 7200, date(2026, 12, 20))
    visible.book(c, s, s["riya"], JAN, visible.KABIR)  # changed by the office: 17,000
    visible.decide(
        c, s, visible.claim(c, s["riya_parent"], 9800, ref="WRONG9"), False, reason="Not in the bank"
    )
    assert _state(c, s, "riya") == "Not paid"
    visible.claim(c, s["riya_parent"], 9800, ref="REAL9")
    assert _state(c, s, "riya") == "Checking"


def test_cancelled_then_booked_again_is_booked_and_not_on_the_not_rebooked_list(school):
    c, s = school
    visible.book(c, s, s["riya"], DEC, visible.RIYA)
    visible.book(c, s, s["riya"], JAN, visible.RIYA)
    visible.book(c, s, s["riya"], JAN, [])
    visible.book(c, s, s["riya"], JAN, visible.KABIR)
    got = care.month(c, s["tenant"], JAN)
    assert [(r["child_id"], r["fee"]) for r in got["rows"]] == [(str(s["riya"]), 17000)]
    assert got["not_rebooked"] == []
    assert care.month(c, s["tenant"], date(2027, 2, 1))["not_rebooked"] == [str(s["riya"])]


def test_another_school_never_shows_and_the_engine_role_can_read_it(school, monkeypatch):
    c, s = school
    visible.book(c, s, s["riya"], JAN, visible.RIYA)
    other = fee_rows.a_fee_school(c, monkeypatch)
    c.execute(
        "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent,"
        " benefit_cap, late_fee_per_day, referral_amount, switching_months, match_days, rules)"
        " values (%s, 'care test', %s, '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied')",
        (other["tenant"], DEC),
    )
    kid = fee_rows.a_child(c, other, fee_rows.a_family(c, other), "N", birthday=visible.OLD)
    visible.book(c, other, kid, DEC, visible.RIYA)
    visible.book(c, other, kid, JAN, visible.RIYA)
    c.execute("set local role app_engine")
    got = care.month(c, s["tenant"], JAN)
    ok, _ = check.CHECKS["care-charged"](c, s["tenant"])
    c.execute("reset role")
    assert [r["child_id"] for r in got["rows"]] == [str(s["riya"])]
    assert got["not_rebooked"] == []
    assert ok


def test_the_route_refuses_a_sign_in_not_on_the_staff_list_and_a_month_that_does_not_read(
    school, monkeypatch
):
    from fastapi.testclient import TestClient

    from engine.api import deps
    from engine.api.app import app
    from tests import rows

    c, s = school
    _, email = rows.a_member_of_staff(c)
    visible.book(c, s, s["riya"], JAN, visible.RIYA)
    monkeypatch.setenv("ENGINE_KEY", "k")
    app.dependency_overrides[deps.get_conn] = lambda: c
    try:
        with TestClient(app, headers={"X-Engine-Key": "k"}) as client:
            no = client.get("/fees/care/2027-01", params={"actor": "nobody@school.invalid"})
            assert no.status_code == 403 and "not on the staff list" in no.json()["detail"]
            bad = client.get("/fees/care/2027-13", params={"actor": email})
            assert bad.status_code == 422 and "a month is YYYY-MM" in bad.text
        with TestClient(app) as keyless:
            assert keyless.get("/fees/care/2027-01", params={"actor": email}).status_code in (401, 403)
    finally:
        app.dependency_overrides.clear()


def test_the_command_never_prints_a_child_or_an_amount(school, monkeypatch):
    c, s = school
    visible.book(c, s, s["riya"], JAN, visible.RIYA)
    monkeypatch.setattr(cli.db, "connect", lambda *a, **k: visible._Same(c))
    res = CliRunner().invoke(cli.fees_app, ["care", "2027-01"])
    assert res.exit_code == 0, res.output
    for secret in ("Riya", str(s["riya"]), "7200", "7,200"):
        assert secret not in res.output


def test_the_charge_check_catches_a_wrong_amount_and_a_charge_left_on_a_cancelled_month(school):
    c, s = school
    riya = visible.book(c, s, s["riya"], JAN, visible.RIYA)
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note,"
        " recorded_by, care_booking_id, service_month) select tenant_id, plan_id, family_id, child_id, 'reversal',"
        " 'Reversal: ' || label, -amount, due_on, id, 'a test', 'a test', care_booking_id, service_month"
        " from fee_charge where care_booking_id = %s and kind = 'service'",
        (riya,),
    )
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on,"
        " recorded_by, care_booking_id, service_month) select tenant_id, plan_id, family_id, child_id, 'service',"
        " 'daycare', label, amount - 1, due_on, 'a test', care_booking_id, service_month from fee_charge"
        " where care_booking_id = %s and kind = 'service' and amount > 0",
        (riya,),
    )
    first = visible.book(c, s, s["kabir"], JAN, visible.RIYA)
    visible.book(c, s, s["kabir"], JAN, [])
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on,"
        " recorded_by, care_booking_id, service_month) select tenant_id, plan_id, family_id, child_id, 'service',"
        " 'daycare', label, amount, due_on, 'a test', care_booking_id, service_month from fee_charge"
        " where care_booking_id = %s and kind = 'service'",
        (first,),
    )
    assert check.CHECKS["care-charged"](c, s["tenant"]) == (
        False,
        "FAIL care-charged: 2 of 2 child-months charged wrong",
    )


def test_the_claims_check_catches_a_payment_of_another_family_or_reference(school):
    c, s = school
    visible.decide(c, s, visible.claim(c, s["riya_parent"], 7200), True)
    assert check.CHECKS["claims-paid-once"](c, s["tenant"])[0]
    for fam, ref in ((s["kabir_family"], "435912887104"), (s["meera_family"], "OTHER-REF")):
        pay = fee_rows.a_payment(c, s, fam, 7200, date(2026, 12, 20), ref=ref)
        c.execute(
            "insert into pii.payment_claim (tenant_id, family_id, parent_id, amount, paid_on, reference, screenshot_id,"
            " status, decided_by, decided_at, fee_payment_id) values (%s, %s, %s, 7200, '2026-12-20', '435912887104',"
            " gen_random_uuid(), 'accepted', 'the office', now(), %s)",
            (s["tenant"], s["meera_family"], s["meera_parent"], pay),
        )
    ok, line = check.CHECKS["claims-paid-once"](c, s["tenant"])
    assert (ok, line) == (False, "FAIL claims-paid-once: 2 claims wrong")
    assert "435912887104" not in line
