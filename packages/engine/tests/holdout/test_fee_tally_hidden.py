"""Hidden (#1051): the bank tally where a model fitting the visible tests could go wrong: money proposed that must
never be (a reversed payment, cash, a payment a person already matched), the earlier of two lines taking the one
payment, a different school's payment, the load as `app_engine` without printing a line, and the route refusing a
sign-in that is not on the staff list. Every person and amount is made up; rolled back."""

import os
from datetime import date, timedelta

import pytest

from engine.core import db
from engine.fees import tally
from tests import fee_bank, fee_rows, rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

PAID = date(2027, 6, 10)


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["family"] = fee_rows.a_family(c, s)
        yield c, s
        c.rollback()


def _day(d: date) -> str:
    return d.strftime("%d/%m/%Y")


def _proposed(c) -> dict:
    return {
        str(r["amount"]): r["proposed_payment_id"]
        for r in c.execute("select amount, proposed_payment_id from pii.fee_bank_line").fetchall()
    }


def test_a_reversed_payment_a_cash_payment_and_an_already_matched_payment_are_never_proposed(school):
    c, s = school
    t, f = s["tenant"], s["family"]
    wrong = fee_rows.a_payment(c, s, f, 600, PAID, "transfer", "UTR1")
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note,"
        " recorded_by) values (%s, %s, -600, %s, 'transfer', 'UTR1', %s, 'entered twice', 'a test')",
        (t, f, PAID, wrong),
    )
    fee_rows.a_payment(c, s, f, 700, PAID, "cash", "R-1")
    taken = fee_rows.a_payment(c, s, f, 800, PAID, "transfer", "UTR2")
    first = c.execute(
        "insert into fee_bank_statement (tenant_id, file_name, loaded_by) values (%s, 'earlier.csv', 'a test')"
        " returning id",
        (t,),
    ).fetchone()["id"]
    gone = c.execute(
        "insert into pii.fee_bank_line (tenant_id, statement_id, line_on, amount, narration) values (%s, %s, %s,"
        " 800, 'the first upload') returning id",
        (t, first, PAID),
    ).fetchone()["id"]
    c.execute(
        "insert into fee_bank_match (tenant_id, line_id, payment_id, matched_by) values (%s, %s, %s, 'a test')",
        (t, gone, taken),
    )
    text = fee_bank.statement(
        (_day(PAID), "600.00", "the reversed one", ""),
        (_day(PAID), "700.00", "paid in cash", ""),
        (_day(PAID), "800.00", "already matched elsewhere", ""),
    )
    got = tally.load(c, "june.csv", text, by="a test")
    assert (got["new"], got["proposed"], got["open"]) == (3, 0, 3)
    assert set(_proposed(c).values()) == {None}


def test_two_lines_of_one_amount_and_one_payment_the_earlier_line_gets_it(school):
    c, s = school
    pay = fee_rows.a_payment(c, s, s["family"], 5000, PAID + timedelta(days=1))
    text = fee_bank.statement(  # the later line is listed first, and is the exact date
        (_day(PAID + timedelta(days=1)), "5,000.00", "the later line", ""),
        (_day(PAID), "5,000.00", "the earlier line", ""),
    )
    got = tally.load(c, "june.csv", text, by="a test")
    assert (got["proposed"], got["open"]) == (1, 1)
    owner = c.execute(
        "select line_on from pii.fee_bank_line where proposed_payment_id = %s", (pay,)
    ).fetchall()
    assert [r["line_on"] for r in owner] == [PAID]


def test_a_different_schools_payment_is_never_proposed(school, monkeypatch):
    c, mine = school
    other = fee_rows.a_fee_school(c, monkeypatch)  # now the school the engine works for
    fee_rows.a_payment(c, other, fee_rows.a_family(c, other), 5000, PAID)
    monkeypatch.setenv(
        "TENANT_SLUG",
        c.execute("select slug from tenant where id = %s", (mine["tenant"],)).fetchone()["slug"],
    )
    got = tally.load(
        c, "june.csv", fee_bank.statement((_day(PAID), "5,000.00", "made-up payer", "")), by="a test"
    )
    assert (got["new"], got["proposed"], got["open"]) == (1, 0, 1)
    assert set(_proposed(c).values()) == {None}


def test_the_load_as_app_engine_proposes_and_prints_no_line(school, capsys, caplog):
    c, s = school
    pay = fee_rows.a_payment(c, s, s["family"], 5000, PAID)
    text = fee_bank.statement((_day(PAID), "5,000.00", "SECRET-NARRATION-77", "SECRET-REF-88"))
    c.execute("set local role app_engine")
    got = tally.load(c, "june.csv", text, by="a test")
    c.execute("reset role")
    assert (got["new"], got["proposed"]) == (1, 1)
    assert list(_proposed(c).values()) == [pay]
    seen = capsys.readouterr()
    assert "SECRET" not in seen.out + seen.err + caplog.text


def test_the_route_refuses_a_sign_in_not_on_the_staff_list_and_loads_for_one_that_is(school, monkeypatch):
    from fastapi.testclient import TestClient

    from engine.api import deps
    from engine.api.app import app

    c, s = school
    _, email = rows.a_member_of_staff(c)
    fee_rows.a_payment(c, s, s["family"], 5000, PAID)
    text = fee_bank.statement((_day(PAID), "5,000.00", "made-up payer", ""))
    monkeypatch.setenv("ENGINE_KEY", "k")
    app.dependency_overrides[deps.get_conn] = lambda: c
    try:
        with TestClient(app, headers={"X-Engine-Key": "k"}) as client:
            no = client.post(
                "/fees/statement", json={"actor": "nobody@school.invalid", "file_name": "j.csv", "text": text}
            )
            assert no.status_code == 403 and "not on the staff list" in no.json()["detail"]
            assert c.execute("select count(*) as n from fee_bank_statement").fetchone()["n"] == 0
            yes = client.post("/fees/statement", json={"actor": email, "file_name": "j.csv", "text": text})
            assert yes.status_code == 200, yes.text
            assert (yes.json()["new"], yes.json()["proposed"]) == (1, 1)
    finally:
        app.dependency_overrides.clear()
