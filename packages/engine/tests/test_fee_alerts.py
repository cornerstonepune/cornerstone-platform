"""The bank's credit alert e-mails become bank lines (ADR 0231): only a message the bank itself signed, only a credit in
a format we know, and then the same tally as a statement upload. Made up; rolled back."""

import os
from datetime import date

import pytest
from psycopg.types.json import Jsonb

from engine.core import db
from engine.fees import alerts, tally
from tests import fee_alert, fee_bank, fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

ON = date(2027, 6, 14)
UTR = "712345678901"


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["pem"], s["txt"] = fee_alert.a_key()
        yield c, s
        c.rollback()


def switch(c, s, on: bool = True, senders: tuple[str, ...] = (fee_alert.BANK,)) -> None:
    c.execute(
        "insert into config (tenant_id, key, value) values (%s, 'fees.alerts', %s)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (
            s["tenant"],
            Jsonb(
                {"on": on, "senders": list(senders), "to": [fee_alert.SCHOOL], "account": fee_alert.ACCOUNT}
            ),
        ),
    )


def lines(c, s) -> int:
    return c.execute(
        "select count(*) as n from pii.fee_bank_line where tenant_id = %s", (s["tenant"],)
    ).fetchone()["n"]


def run(c, s, *messages: bytes) -> alerts.Read:
    return alerts.run(
        c,
        fee_alert.Box(*messages),
        dnsfunc=fee_alert.dns({fee_alert.BANK: s["txt"]}),
        reader=fee_alert.a_reader(ON, "25000.00", UTR),
    )


def test_off_or_no_token_reads_nothing(school):
    """Done when 1: no config, the switch off, or no mailbox: nothing is read, and it says why."""
    c, s = school
    good = fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"])
    assert run(c, s, good)["skipped"] and lines(c, s) == 0
    switch(c, s, on=False)
    assert run(c, s, good)["skipped"] and lines(c, s) == 0
    switch(c, s)
    got = alerts.run(c, None, dnsfunc=fee_alert.dns({fee_alert.BANK: s["txt"]}))
    assert got["skipped"] and lines(c, s) == 0


def test_only_the_banks_own_signature_counts(school):
    """Done when 2: unsigned, signed by another domain, or changed after signing creates nothing."""
    c, s = school
    switch(c, s)
    plain = fee_alert.a_message("CREDIT")
    other_pem, other_txt = fee_alert.a_key()
    other = fee_alert.signed(
        fee_alert.a_message("CREDIT", sender=f"alerts@{fee_alert.BANK}"), other_pem, "other.example"
    )
    changed = fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"]).replace(b"CREDIT", b"CREDIT 99")
    got = alerts.run(
        c,
        fee_alert.Box(plain, other, changed),
        dnsfunc=fee_alert.dns({fee_alert.BANK: s["txt"], "other.example": other_txt}),
        reader=fee_alert.a_reader(ON, "25000.00", UTR),
    )
    assert (got["read"], got["unsigned"], got["new"]) == (3, 3, 0)
    assert lines(c, s) == 0


def test_a_signed_message_we_cannot_read_creates_nothing(school):
    """Done when 3."""
    c, s = school
    switch(c, s)
    got = run(c, s, fee_alert.signed(fee_alert.a_message("Your OTP is 123456"), s["pem"]))
    assert (got["unsigned"], got["unread"], got["new"]) == (0, 1, 0)
    assert lines(c, s) == 0


def test_a_signed_alert_is_one_line_once(school):
    """Done when 4: one line under one statement written by the reader; a second read adds nothing."""
    c, s = school
    switch(c, s)
    alert = fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"])
    got = run(c, s, alert)
    assert (got["new"], got["already"]) == (1, 0)
    again = run(c, s, alert)
    assert (again["new"], again["already"]) == (0, 1)
    assert lines(c, s) == 1
    st = c.execute("select loaded_by from fee_bank_statement where tenant_id = %s", (s["tenant"],)).fetchall()
    assert [r["loaded_by"] for r in st] == [alerts.BY, alerts.BY]


def test_the_statement_later_does_not_store_it_again(school):
    """Done when 5: the same credit in an uploaded statement, a day later, is `already`."""
    c, s = school
    switch(c, s)
    run(c, s, fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"]))
    text = fee_bank.statement(("15/06/2027", "25,000.00", f"UPI/{UTR}/PARENT/made-up", ""))
    got = tally.load(c, "june.csv", text, by="test")
    assert (got["new"], got["already"]) == (0, 1)
    assert lines(c, s) == 1


def test_a_customers_own_alert_is_not_the_schools(school):
    """Done when 2: the bank's genuine signature on an alert addressed to someone else creates nothing."""
    c, s = school
    switch(c, s)
    got = run(c, s, fee_alert.signed(fee_alert.a_message("CREDIT", to="parent@home.example"), s["pem"]))
    assert (got["unsigned"], got["new"]) == (1, 0)


def test_an_alert_for_another_account_creates_nothing(school):
    """Done when 3: signed, addressed to the school, but not a credit to the school's own account."""
    c, s = school
    switch(c, s)
    got = run(c, s, fee_alert.signed(fee_alert.a_message("CREDIT", account="XX9999"), s["pem"]))
    assert (got["unread"], got["new"]) == (1, 0)
