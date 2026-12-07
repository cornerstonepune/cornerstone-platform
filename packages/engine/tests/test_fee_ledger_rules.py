"""The fee account's rules the database itself holds (migration 20270226090000, ADR 0144): the 2027-28 plan is seeded for
every school from the two fee sheets; money is never edited, a reversal is the exact opposite of one line, once; cash
and cheques carry their numbers; a bounced cheque puts its amount back on the balance; a bank line matches only a
standing payment of its amount. All rows are made up and rolled back."""

import os
import uuid
from decimal import Decimal

import psycopg
import pytest

from engine.core import db

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def school():
    with db.connect() as c:
        t = c.execute(
            "insert into tenant (slug, name) values (%s, 'F2 rules') returning id",
            (f"f2r-{uuid.uuid4().hex[:8]}",),
        ).fetchone()["id"]
        fam = c.execute("insert into family (tenant_id) values (%s) returning id", (t,)).fetchone()["id"]
        plan = c.execute(
            "select id from fee_plan where tenant_id = %s and year_label = '2027-28'", (t,)
        ).fetchone()
        yield c, t, fam, plan["id"]
        c.rollback()


def _pay(c, t, fam, amount, route="transfer", reference="UTR1", reverses=None, note=None):
    return c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " values (%s, %s, %s, '2027-03-20', %s, %s, %s, %s, 'a test') returning id",
        (t, fam, amount, route, reference, reverses, note),
    ).fetchone()["id"]


def _balance(c, fam):
    return c.execute("select owed, paid, balance from fee_account where family_id = %s", (fam,)).fetchone()


def _refused(c, sql, args=()):
    with pytest.raises(psycopg.Error), c.transaction():
        c.execute(sql, args)


def test_every_school_gets_the_2027_28_plan_from_the_fee_sheets(school):
    c, t, _, plan = school
    bands = {
        r["code"]: (r["annual_fee"], r["heads"])
        for r in c.execute(
            "select b.code, b.annual_fee, sum(h.amount) as heads from fee_band b join fee_head h"
            " on h.plan_id = b.plan_id and h.band_code = b.code where b.plan_id = %s group by b.code, b.annual_fee",
            (plan,),
        ).fetchall()
    }
    assert {k: v[0] for k, v in bands.items()} == {
        "PG": 96000,
        "N": 110000,
        "KG": 130000,
        "G1": 150000,
        "G2-4": 165000,
    }
    assert all(fee == heads for fee, heads in bands.values())
    grade = {
        r["grade_code"]: r["band_code"]
        for r in c.execute("select grade_code, band_code from fee_band_grade where plan_id = %s", (plan,))
    }
    assert grade["G5"] == "G2-4" and grade["K1"] == grade["K2"] == "KG"
    months = {
        r["month"]: r["months"]
        for r in c.execute("select month, months from fee_part_year where plan_id = %s", (plan,)).fetchall()
    }
    assert months[6] == 12 and months[12] == 6 and months[5] == 1
    assert (
        c.execute("select count(*) as n from fee_example where plan_id = %s", (plan,)).fetchone()["n"] == 11
    )


def test_a_payment_is_never_edited_and_a_reversal_is_its_exact_opposite_once(school):
    c, t, fam, _ = school
    p = _pay(c, t, fam, 42500)
    _refused(c, "update fee_payment set amount = 1 where id = %s", (p,))
    _refused(c, "delete from fee_payment where id = %s", (p,))
    _refused(
        c,
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reverses, note, recorded_by)"
        " values (%s, %s, -42000, '2027-03-21', 'transfer', %s, 'typed wrong', 'a test')",
        (t, fam, p),
    )
    _pay(c, t, fam, -42500, reverses=p, note="typed wrong")
    _refused(
        c,
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reverses, note, recorded_by)"
        " values (%s, %s, -42500, '2027-03-21', 'transfer', %s, 'again', 'a test')",
        (t, fam, p),
    )
    assert _balance(c, fam)["paid"] == 0


def test_cash_needs_its_receipt_number(school):
    c, t, fam, _ = school
    _refused(
        c,
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, recorded_by)"
        " values (%s, %s, 5000, '2027-03-20', 'cash', 'a test')",
        (t, fam),
    )
    _pay(c, t, fam, 5000, route="cash", reference="R-0001")


def test_a_bounced_cheque_puts_its_amount_back_on_the_balance(school):
    c, t, fam, plan = school
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, kind, label, amount, due_on, recorded_by, note)"
        " values (%s, %s, %s, 'late_fee', 'Late fee', 70000, '2027-03-20', 'a test', 'made up')",
        (t, plan, fam),
    )
    cheque = _pay(c, t, fam, 70000, route="cheque", reference="000123")
    assert _balance(c, fam)["balance"] == 0
    c.execute(
        "insert into fee_cheque_event (tenant_id, payment_id, event, on_date, recorded_by)"
        " values (%s, %s, 'bounced', '2027-03-25', 'a test')",
        (t, cheque),
    )
    assert _balance(c, fam)["balance"] == Decimal("70000")
    _refused(
        c,
        "insert into fee_cheque_event (tenant_id, payment_id, event, on_date, recorded_by)"
        " values (%s, %s, 'cleared', '2027-03-26', 'a test')",
        (t, cheque),
    )


def test_a_bank_line_matches_only_a_standing_payment_of_its_amount(school):
    c, t, fam, _ = school
    p = _pay(c, t, fam, 42500)
    st = c.execute(
        "insert into fee_bank_statement (tenant_id, file_name, loaded_by) values (%s, 'made-up.csv', 'a test')"
        " returning id",
        (t,),
    ).fetchone()["id"]
    line = c.execute(
        "insert into pii.fee_bank_line (tenant_id, statement_id, line_on, amount) values (%s, %s, '2027-03-20', 42000)"
        " returning id",
        (t, st),
    ).fetchone()["id"]
    _refused(
        c,
        "insert into fee_bank_match (tenant_id, line_id, payment_id, matched_by) values (%s, %s, %s, 'a test')",
        (t, line, p),
    )
    c.execute(
        "insert into fee_bank_match (tenant_id, line_id, note, matched_by) values (%s, %s, 'daycare, not a fee', 'a test')",
        (t, line),
    )
