"""Hidden edges of the alert reader (ADR 0231): money recorded with no click must come only from the bank's own signed
credit. Made up; rolled back."""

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
        c.execute(
            "insert into config (tenant_id, key, value) values (%s, 'fees.alerts', %s)"
            " on conflict (tenant_id, key) do update set value = excluded.value",
            (
                s["tenant"],
                Jsonb(
                    {
                        "on": True,
                        "senders": [fee_alert.BANK],
                        "to": [fee_alert.SCHOOL],
                        "account": fee_alert.ACCOUNT,
                    }
                ),
            ),
        )
        yield c, s
        c.rollback()


def go(c, s, *messages, records=None, amount="25000.00", on=ON):
    return alerts.run(
        c,
        fee_alert.Box(*messages),
        dnsfunc=fee_alert.dns(records or {fee_alert.BANK: s["txt"]}),
        reader=fee_alert.a_reader(on, amount, UTR),
    )


def n_lines(c, s):
    return c.execute(
        "select count(*) as n from pii.fee_bank_line where tenant_id = %s", (s["tenant"],)
    ).fetchone()["n"]


def test_a_sub_domain_is_not_the_bank(school):
    c, s = school
    pem, txt = fee_alert.a_key()
    m = fee_alert.signed(fee_alert.a_message("CREDIT"), pem, f"mail.{fee_alert.BANK}")
    got = go(c, s, m, records={fee_alert.BANK: s["txt"], f"mail.{fee_alert.BANK}": txt})
    assert got["unsigned"] == 1 and n_lines(c, s) == 0


def test_a_parent_domain_listed_does_not_admit_a_look_alike(school):
    c, s = school
    pem, txt = fee_alert.a_key()
    m = fee_alert.signed(fee_alert.a_message("CREDIT"), pem, f"{fee_alert.BANK}.evil.example")
    got = go(c, s, m, records={fee_alert.BANK: s["txt"], f"{fee_alert.BANK}.evil.example": txt})
    assert got["unsigned"] == 1 and n_lines(c, s) == 0


def test_a_good_signature_after_a_bad_one_still_counts(school):
    c, s = school
    pem, txt = fee_alert.a_key()
    base = fee_alert.a_message("CREDIT")
    m = fee_alert.signed(fee_alert.signed(base, s["pem"]), pem, "other.example")
    got = go(c, s, m, records={fee_alert.BANK: s["txt"]})
    assert (got["unsigned"], got["new"]) == (0, 1)


def test_dns_failure_is_unsigned_not_a_crash(school):
    c, s = school

    def boom(*a, **k):
        raise OSError("no dns")

    got = alerts.run(
        c,
        fee_alert.Box(fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"])),
        dnsfunc=boom,
        reader=fee_alert.a_reader(ON, "25000.00", UTR),
    )
    assert got["unsigned"] == 1 and n_lines(c, s) == 0


def test_empty_senders_reads_nothing(school):
    c, s = school
    c.execute(
        "update config set value = %s where tenant_id = %s and key = 'fees.alerts'",
        (
            Jsonb({"on": True, "senders": [], "to": [fee_alert.SCHOOL], "account": fee_alert.ACCOUNT}),
            s["tenant"],
        ),
    )
    got = go(c, s, fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"]))
    assert got["skipped"] and n_lines(c, s) == 0


def test_a_run_that_finds_nothing_writes_no_statement(school):
    c, s = school
    go(c, s, fee_alert.signed(fee_alert.a_message("nothing"), s["pem"]))
    n = c.execute(
        "select count(*) as n from fee_bank_statement where tenant_id = %s", (s["tenant"],)
    ).fetchone()["n"]
    assert n == 0


def test_statement_two_days_later_is_a_new_line(school):
    c, s = school
    go(c, s, fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"]))
    got = tally.load(c, "j.csv", fee_bank.statement(("16/06/2027", "25,000.00", f"UPI/{UTR}/X", "")), by="t")
    assert got["new"] == 1


def test_statement_other_amount_is_a_new_line(school):
    c, s = school
    go(c, s, fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"]))
    got = tally.load(c, "j.csv", fee_bank.statement(("14/06/2027", "25,001.00", f"UPI/{UTR}/X", "")), by="t")
    assert got["new"] == 1


def test_statement_dedupe_needs_an_alert_line(school):
    """Two uploaded statements with the same UTR on different days are not folded into each other by item 5."""
    c, s = school
    tally.load(c, "a.csv", fee_bank.statement(("14/06/2027", "25,000.00", f"UPI/{UTR}/X", "")), by="t")
    got = tally.load(c, "b.csv", fee_bank.statement(("15/06/2027", "25,000.00", f"UPI/{UTR}/Y", "")), by="t")
    assert got["new"] == 1


def test_a_customers_own_alert_forwarded_is_not_the_schools(school):
    """ADR 0231 item 2: the bank's genuine signature, but addressed to someone else."""
    c, s = school
    m = fee_alert.signed(fee_alert.a_message("CREDIT", to="parent@home.example"), s["pem"])
    got = go(c, s, m)
    assert got["unsigned"] == 1 and n_lines(c, s) == 0


def test_the_school_and_someone_else_in_to_is_not_the_schools(school):
    c, s = school
    m = fee_alert.signed(
        fee_alert.a_message("CREDIT", to=f"{fee_alert.SCHOOL}, parent@home.example"), s["pem"]
    )
    got = go(c, s, m)
    assert got["unsigned"] == 1 and n_lines(c, s) == 0


def test_a_signature_that_does_not_cover_to_does_not_count(school):
    c, s = school
    m = fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"], headers=(b"from", b"subject", b"date"))
    got = go(c, s, m)
    assert got["unsigned"] == 1 and n_lines(c, s) == 0


def test_a_body_length_signature_does_not_count(school):
    """`l=` lets text be added after the signed part."""
    c, s = school
    m = fee_alert.signed(fee_alert.a_message("hello"), s["pem"], length=True) + b"CREDIT\r\n"
    got = go(c, s, m)
    assert got["unsigned"] == 1 and n_lines(c, s) == 0


def test_no_to_in_config_reads_nothing(school):
    c, s = school
    c.execute(
        "update config set value = %s where tenant_id = %s and key = 'fees.alerts'",
        (Jsonb({"on": True, "senders": [fee_alert.BANK], "account": fee_alert.ACCOUNT}), s["tenant"]),
    )
    got = go(c, s, fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"]))
    assert got["skipped"] and n_lines(c, s) == 0


def test_no_account_in_config_reads_nothing(school):
    c, s = school
    c.execute(
        "update config set value = %s where tenant_id = %s and key = 'fees.alerts'",
        (Jsonb({"on": True, "senders": [fee_alert.BANK], "to": [fee_alert.SCHOOL]}), s["tenant"]),
    )
    got = go(c, s, fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"]))
    assert got["skipped"] and n_lines(c, s) == 0


def test_a_signed_credit_to_another_account_is_unread(school):
    """ADR 0231 item 3: bank-signed and addressed to the school, but crediting someone else's account."""
    c, s = school
    got = go(c, s, fee_alert.signed(fee_alert.a_message("CREDIT", account="XX9999"), s["pem"]))
    assert (got["unread"], got["new"]) == (1, 0)


def test_a_malformed_message_does_not_stop_the_others(school):
    c, s = school
    bad = b"To : x\r\nFrom: someone\r\nSubject: hi\r\n\r\nCREDIT\r\n"
    good = fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"])
    got = go(c, s, bad, good)
    assert got["new"] == 1 and got["read"] == 2


class FlakyBox(fee_alert.Box):
    def raw(self, message_id: str) -> bytes:
        if message_id == "m0":
            raise RuntimeError("gone between list and get")
        return super().raw(message_id)


def test_a_message_that_cannot_be_fetched_waits_and_the_rest_go_on(school):
    c, s = school
    good = fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"])
    got = alerts.run(
        c,
        FlakyBox(b"whatever", good),
        dnsfunc=fee_alert.dns({fee_alert.BANK: s["txt"]}),
        reader=fee_alert.a_reader(ON, "25000.00", UTR),
    )
    assert (got["failed"], got["new"]) == (1, 1)


def test_statement_first_then_the_alert_is_already(school):
    """Item 5 both ways: the upload came before the alert was read (the switch's first day, a token outage)."""
    c, s = school
    tally.load(c, "j.csv", fee_bank.statement(("14/06/2027", "25,000.00", f"UPI/{UTR}/X", "")), by="t")
    got = go(c, s, fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"]), on=date(2027, 6, 15))
    assert (got["new"], got["already"]) == (0, 1)
    assert n_lines(c, s) == 1


def test_a_short_alert_reference_hides_nothing(school):
    c, s = school
    alerts.run(
        c,
        fee_alert.Box(fee_alert.signed(fee_alert.a_message("CREDIT"), s["pem"])),
        dnsfunc=fee_alert.dns({fee_alert.BANK: s["txt"]}),
        reader=fee_alert.a_reader(ON, "25000.00", "X1"),
    )
    got = tally.load(
        c, "j.csv", fee_bank.statement(("15/06/2027", "25,000.00", "NEFT X1 OTHER PARENT", "")), by="t"
    )
    assert got["new"] == 1
