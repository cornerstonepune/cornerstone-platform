"""Every payment gets a numbered receipt (SO-receipt, ADR 0165): the rules the database holds, so the desk, the bulk
upload and an accepted daycare claim all number the same way. Hidden: money and the database's own refusals. Every
person is made up; rolled back."""

import json
import os
from datetime import date
from decimal import Decimal

import psycopg
import pytest

from engine.core import db
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

DEC = date(2026, 12, 15)
MAR = date(2027, 3, 20)


def _switch_on(c, s, prefix="R", first=1, start="2026-12-01"):
    c.execute(
        "insert into config (tenant_id, key, value, description) values (%s, 'fees.receipts', %s::jsonb, 'a test')"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (s["tenant"], json.dumps({"prefix": prefix, "from": start, "first_number": first})),
    )


def _charge(c, s, family, kid, label, amount, due, kind="instalment", **kw):
    cols = {
        "instalment_seq": 1 if kind == "instalment" else None,
        "benefit": None,
        "one_time_code": None,
        **kw,
    }
    return c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, instalment_seq,"
        " benefit, one_time_code, recorded_by) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'a test')"
        " returning id",
        (s["tenant"], s["plan"], family, kid, kind, label, amount, due, cols["instalment_seq"], cols["benefit"],
         cols["one_time_code"]),
    ).fetchone()["id"]  # fmt: skip


def _pay(c, s, family, amount, paid_on=date(2026, 12, 7), route="transfer", ref="UTR 1"):
    return fee_rows.a_payment(c, s, family, amount, paid_on, route, ref)


def _receipt(c, payment):
    return c.execute("select * from fee_receipt where payment_id = %s", (payment,)).fetchone()


def _two_children(c, s):
    """The drawing's Pepper family: two children, a 25,000 seat booking each (15 Dec), then a 1st instalment each."""
    fam = s["family"]
    finn = fee_rows.a_child(c, s, fam, "G2", first="Finn")
    mina = fee_rows.a_child(c, s, fam, "K2", first="Mina")
    _charge(c, s, fam, finn, "Seat booking 2027-28", 25000, DEC)
    _charge(c, s, fam, mina, "Seat booking 2027-28", 25000, DEC)
    _charge(c, s, fam, finn, "1st instalment 2027-28", 74500, MAR, instalment_seq=2)
    _charge(c, s, fam, mina, "1st instalment 2027-28", 61000, MAR, instalment_seq=2)
    return finn, mina


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["family"] = fee_rows.a_family(c, s)
        yield c, s
        c.rollback()


def test_no_setting_no_receipt_so_merging_changes_nothing_on_live(school):
    c, s = school
    pay = _pay(c, s, s["family"], 25000)
    assert _receipt(c, pay) is None
    row = c.execute("select receipt_no, receipt_seq from fee_payment where id = %s", (pay,)).fetchone()
    assert row["receipt_no"] is None and row["receipt_seq"] is None


def test_numbers_run_in_order_within_the_financial_year_from_the_first_number(school):
    c, s = school
    _switch_on(c, s, prefix="CS", first=1188)
    a = _pay(c, s, s["family"], 25000)
    b = _pay(c, s, s["family"], 10000)
    other = fee_rows.a_family(c, s)
    d = _pay(c, s, other, 5000)
    assert [_receipt(c, p)["receipt_no"] for p in (a, b, d)] == [
        "CS/26-27/1188",
        "CS/26-27/1189",
        "CS/26-27/1190",
    ]
    # 1 April starts a new year at 1, not at the first number again (that is for continuing the paper book once)
    e = _pay(c, s, s["family"], 5000, paid_on=date(2027, 4, 1))
    assert _receipt(c, e)["receipt_no"] == "CS/27-28/0001"


def test_a_payment_before_the_from_date_and_a_reversal_get_no_receipt(school):
    c, s = school
    _switch_on(c, s, start="2026-12-10")
    early = _pay(c, s, s["family"], 25000, paid_on=date(2026, 12, 9))
    late = _pay(c, s, s["family"], 25000, paid_on=date(2026, 12, 10))
    assert _receipt(c, early) is None
    assert _receipt(c, late)["receipt_seq"] == 1
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " values (%s, %s, -25000, '2026-12-11', 'transfer', 'UTR 1', %s, 'typed twice', 'a test')",
        (s["tenant"], s["family"], late),
    )
    n = c.execute(
        "select count(*) as n from fee_payment where family_id = %s and receipt_no is not null",
        (s["family"],),
    ).fetchone()["n"]
    assert n == 1


def test_a_reversed_payment_keeps_its_number_and_reads_as_cancelled(school):
    c, s = school
    _switch_on(c, s)
    pay = _pay(c, s, s["family"], 25000)
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " values (%s, %s, -25000, '2026-12-08', 'transfer', 'UTR 1', %s, 'typed twice', 'a test')",
        (s["tenant"], s["family"], pay),
    )
    r = _receipt(c, pay)
    assert (r["receipt_no"], r["status"], r["cancelled_why"], r["cancelled_on"]) == (
        "R/26-27/0001",
        "cancelled",
        "reversed",
        date(2026, 12, 8),
    )
    nxt = _pay(c, s, s["family"], 25000)
    assert _receipt(c, nxt)["receipt_no"] == "R/26-27/0002"  # never reused


def test_a_cheque_waits_then_stands_or_is_cancelled(school):
    c, s = school
    _switch_on(c, s)
    good = _pay(c, s, s["family"], 25000, route="cheque", ref="004512")
    bad = _pay(c, s, s["family"], 25000, route="cheque", ref="118230")
    assert _receipt(c, good)["status"] == "cheque_waiting"
    for pay, event in [(good, "cleared"), (bad, "bounced")]:
        c.execute(
            "insert into fee_cheque_event (tenant_id, payment_id, event, on_date, recorded_by)"
            " values (%s, %s, %s, '2026-12-09', 'a test')",
            (s["tenant"], pay, event),
        )
    assert _receipt(c, good)["status"] == "issued"
    r = _receipt(c, bad)
    assert (r["status"], r["cancelled_why"], r["cancelled_on"]) == ("cancelled", "bounced", date(2026, 12, 9))


def test_applied_oldest_charge_first_and_balance_after(school):
    c, s = school
    _switch_on(c, s)
    finn, mina = _two_children(c, s)
    first = _receipt(c, _pay(c, s, s["family"], 74500))
    got = [(a["label"], a["child_id"], Decimal(str(a["amount"]))) for a in first["receipt_applied"]]
    # charges due the same day were raised together: which child's comes first is fixed by the row, not by the test
    assert sorted(got[:2]) == sorted(
        [("Seat booking 2027-28", str(finn), 25000), ("Seat booking 2027-28", str(mina), 25000)]
    )
    assert (got[2][0], got[2][2]) == ("1st instalment 2027-28", Decimal("24500"))
    first_inst = got[2][1]
    assert first["receipt_balance_after"] == Decimal("111000.00")  # 185,500 owed - 74,500
    assert first["receipt_words"] == "Rupees seventy-four thousand five hundred only"
    # the next payment starts where the last stopped, and what passes every charge is an advance
    second = _receipt(c, _pay(c, s, s["family"], 120000))
    got = [(a["label"], a.get("child_id"), Decimal(str(a["amount"]))) for a in second["receipt_applied"]]
    rest = Decimal("74500") - 24500 if first_inst == str(finn) else Decimal("61000") - 24500
    assert got[0] == ("1st instalment 2027-28", first_inst, rest)
    assert got[1][0] == "1st instalment 2027-28" and got[1][1] != first_inst
    assert got[2] == ("Advance", None, 120000 - rest - got[1][2])
    assert sum(g[2] for g in got) == 120000
    assert second["receipt_balance_after"] == Decimal("-9000.00")
    bal = c.execute("select balance from fee_account where family_id = %s", (s["family"],)).fetchone()[
        "balance"
    ]
    assert bal == second["receipt_balance_after"]


def test_a_benefit_counts_as_credit_before_the_payment(school):
    c, s = school
    _switch_on(c, s)
    finn, _ = _two_children(c, s)
    _charge(c, s, s["family"], finn, "Sibling benefit", -5000, MAR, kind="benefit", benefit="sibling")
    r = _receipt(c, _pay(c, s, s["family"], 25000))
    got = [(a["label"], Decimal(str(a["amount"]))) for a in r["receipt_applied"]]
    # 5,000 of credit covers the first 5,000 owed, so 25,000 pays the rest of one booking and 5,000 of the other
    assert got == [("Seat booking 2027-28", Decimal("20000")), ("Seat booking 2027-28", Decimal("5000"))]


def test_a_receipt_is_never_edited_and_the_database_refuses_a_half_receipt(school):
    c, s = school
    _switch_on(c, s)
    pay = _pay(c, s, s["family"], 25000)
    with pytest.raises(psycopg.Error):
        with c.transaction():
            c.execute("update fee_payment set receipt_no = 'R/26-27/9999' where id = %s", (pay,))
    with pytest.raises(psycopg.Error):
        with c.transaction():
            c.execute(
                "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by,"
                " receipt_no) values (%s, %s, 100, '2026-12-07', 'transfer', 'x', 'a test', 'R/26-27/0500')",
                (s["tenant"], s["family"]),
            )


def test_a_rolled_back_payment_leaves_no_gap(school):
    c, s = school
    _switch_on(c, s)
    _pay(c, s, s["family"], 1000)
    try:
        with c.transaction():
            _pay(c, s, s["family"], 2000)
            raise RuntimeError("the desk failed after the insert")
    except RuntimeError:
        pass
    third = _pay(c, s, s["family"], 3000)
    assert _receipt(c, third)["receipt_no"] == "R/26-27/0002"


def test_the_parent_reads_only_their_own_familys_receipts(school):
    c, s = school
    _switch_on(c, s)
    mine = c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'Mother') returning id",
        (s["tenant"], s["family"]),
    ).fetchone()["id"]
    other = fee_rows.a_family(c, s)
    _pay(c, s, s["family"], 25000)
    theirs = _receipt(c, _pay(c, s, other, 50000))["receipt_no"]
    rows = c.execute("select receipt_no from pii.parent_receipts(%s)", (mine,)).fetchall()
    assert [r["receipt_no"] for r in rows] == ["R/26-27/0001"]
    assert c.execute("select * from pii.parent_receipts(%s, %s)", (mine, theirs)).fetchall() == []


def test_words_in_the_indian_system():
    with db.connect() as c:
        got = c.execute(
            "select internal.rupees_in_words(18344500) as a, internal.rupees_in_words(100000) as b,"
            " internal.rupees_in_words(2050.5) as d"
        ).fetchone()
    assert got["a"] == "Rupees one crore eighty-three lakh forty-four thousand five hundred only"
    assert got["b"] == "Rupees one lakh only"
    assert got["d"] == "Rupees two thousand fifty and fifty paise only"
