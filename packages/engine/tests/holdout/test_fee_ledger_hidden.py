"""Hidden (#1050): the pay-in-full benefit and the account checks where a model fitting the visible tests could go wrong.
Money and the database: a payment after the 1st instalment's date, a reversed payment, a bounced cheque, the cap after
the sibling benefit, a reversed benefit given again, the run as `app_engine`, and each check failing on a planted fault.
Every person is made up; rolled back."""

import os
from datetime import date

import pytest

from engine.core import db
from engine.fees import ledger
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

YEAR = fee_rows.YEAR
DUE1 = date(2027, 3, 20)


def _charge(c, s, family, kid, kind, label, amount, due=DUE1, **kw):
    cols = {"instalment_seq": None, "benefit": None, "note": None, "reverses": None, **kw}
    return c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, instalment_seq,"
        " benefit, note, reverses, recorded_by) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'a test')"
        " returning id",
        (s["tenant"], s["plan"], family, kid, kind, label, amount, due, cols["instalment_seq"], cols["benefit"],
         cols["note"], cols["reverses"]),
    ).fetchone()["id"]  # fmt: skip


def _g3(c, s, family, *, sibling=0):
    """A Grade 3 child charged 25,000 + 70,000 + 70,000, and a sibling benefit line when `sibling` is given."""
    kid = fee_rows.a_child(c, s, family, "G3")
    for seq, amount in [(1, 25000), (2, 70000), (3, 70000)]:
        _charge(c, s, family, kid, "instalment", f"Instalment {seq}", amount, instalment_seq=seq)
    if sibling:
        _charge(c, s, family, kid, "benefit", "Sibling benefit", -sibling, benefit="sibling")
    return kid


def _reverse(c, s, payment, paid_on):
    """The exact opposite of a payment, dated `paid_on`."""
    p = c.execute("select * from fee_payment where id = %s", (payment,)).fetchone()
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " values (%s, %s, %s, %s, %s, %s, %s, 'typed wrong', 'a test')",
        (s["tenant"], p["family_id"], -p["amount"], paid_on, p["route"], p["reference"], payment),
    )


def _pif(c, kid):
    return [r["amount"] for r in c.execute(
        "select amount from fee_charge where child_id = %s and benefit = 'pay_in_full' order by created_at, id", (kid,)
    ).fetchall()]  # fmt: skip


@pytest.fixture
def school(monkeypatch):
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["family"] = fee_rows.a_family(c, s)
        yield c, s
        c.rollback()


def test_only_payments_on_or_before_the_first_instalment_count_and_they_add_up(school):
    c, s = school
    late, split = fee_rows.a_family(c, s), fee_rows.a_family(c, s)
    late_kid, split_kid = _g3(c, s, late), _g3(c, s, split)
    fee_rows.a_payment(c, s, late, 156750, date(2027, 3, 21))
    fee_rows.a_payment(c, s, split, 100000, date(2027, 3, 1))
    fee_rows.a_payment(c, s, split, 56750, DUE1, "cash", "R-1")
    counts = ledger.pay_in_full(c, YEAR, by="a test")
    assert (counts["granted"], counts["not_paid"], counts["lines"]) == (1, 1, 1)
    assert _pif(c, late_kid) == [] and _pif(c, split_kid) == [-8250]


def test_a_reversed_payment_and_a_bounced_cheque_do_not_count(school):
    c, s = school
    wrong, bounced, kept = (fee_rows.a_family(c, s) for _ in range(3))
    kids = {f: _g3(c, s, f) for f in (wrong, bounced, kept)}
    typed = fee_rows.a_payment(c, s, wrong, 156750, date(2027, 3, 10))
    _reverse(c, s, typed, date(2027, 3, 25))  # reversed after the date: the payment still does not stand
    cheque = fee_rows.a_payment(c, s, bounced, 156750, date(2027, 3, 10), "cheque", "000777")
    c.execute(
        "insert into fee_cheque_event (tenant_id, payment_id, event, on_date, recorded_by)"
        " values (%s, %s, 'bounced', '2027-03-25', 'a test')",
        (s["tenant"], cheque),
    )
    fee_rows.a_payment(
        c, s, kept, 156750, date(2027, 3, 10), "cheque", "000778"
    )  # a cheque still waiting stands
    counts = ledger.pay_in_full(c, YEAR, by="a test")
    assert (counts["granted"], counts["not_paid"]) == (1, 2)
    assert _pif(c, kids[wrong]) == _pif(c, kids[bounced]) == [] and _pif(c, kids[kept]) == [-8250]


def test_the_benefit_is_held_to_the_cap_after_the_sibling_benefit(school):
    c, s = school
    capped, short, zero = (fee_rows.a_family(c, s) for _ in range(3))
    # the elder 8,250; the younger (sibling benefit 8,250 already) only the 1,750 the cap of 10,000 leaves
    elder, younger = _g3(c, s, capped), _g3(c, s, capped, sibling=8250)
    s_elder, s_younger = _g3(c, s, short), _g3(c, s, short, sibling=8250)
    only, no_room = _g3(c, s, zero), _g3(c, s, zero, sibling=10000)
    fee_rows.a_payment(c, s, capped, 311750, DUE1)  # 3,21,750 charged less the 10,000 of benefit
    fee_rows.a_payment(c, s, short, 311749, DUE1)  # a rupee short: an uncapped 16,500 would have let it in
    fee_rows.a_payment(c, s, zero, 311750, DUE1)
    counts = ledger.pay_in_full(c, YEAR, by="a test")
    assert (counts["granted"], counts["not_paid"], counts["lines"]) == (2, 1, 3)
    assert _pif(c, elder) == [-8250] and _pif(c, younger) == [-1750]
    assert _pif(c, s_elder) == _pif(c, s_younger) == []
    assert _pif(c, only) == [-8250] and _pif(c, no_room) == []  # a cap used up leaves no line at all


def test_a_second_run_adds_nothing_and_a_reversed_benefit_can_be_given_again(school):
    c, s = school
    fam = fee_rows.a_family(c, s)
    kid = _g3(c, s, fam)
    fee_rows.a_payment(c, s, fam, 156750, DUE1)
    ledger.pay_in_full(c, YEAR, by="a test")
    assert ledger.pay_in_full(c, YEAR, by="a test")["lines"] == 0
    first = c.execute(
        "select id from fee_charge where child_id = %s and benefit = 'pay_in_full'", (kid,)
    ).fetchone()
    _charge(c, s, fam, kid, "reversal", "Reversal", 8250, reverses=first["id"], note="given in error")
    again = ledger.pay_in_full(c, YEAR, by="a test")
    assert (again["granted"], again["already"], again["lines"]) == (1, 0, 1)
    live = c.execute(
        "select count(*) as n from fee_charge f where child_id = %s and benefit = 'pay_in_full' and not exists"
        " (select 1 from fee_charge r where r.reverses = f.id)",
        (kid,),
    ).fetchone()["n"]
    assert live == 1


def test_the_run_and_the_checks_as_app_engine(school):
    c, s = school
    fam = fee_rows.a_family(c, s)
    kid = _g3(c, s, fam)
    fee_rows.a_payment(c, s, fam, 156750, DUE1)
    cheque = fee_rows.a_payment(c, s, fam, 500, DUE1, "cheque", "000999")
    c.execute(
        "insert into fee_cheque_event (tenant_id, payment_id, event, on_date, recorded_by)"
        " values (%s, %s, 'bounced', '2027-03-25', 'a test')",
        (s["tenant"], cheque),
    )
    c.execute("set local role app_engine")
    counts = ledger.pay_in_full(c, YEAR, by="hidden-f2-actor")
    results = [
        f(c, s["tenant"])
        for f in (
            ledger.check_balance,
            ledger.check_never_changed,
            ledger.check_cheques,
            ledger.check_pay_in_full,
        )
    ]
    c.execute("reset role")
    assert (counts["granted"], counts["lines"]) == (1, 1)
    assert all(ok for ok, _ in results), [line for _, line in results]
    assert c.execute(
        "select recorded_by from fee_charge where child_id = %s and kind = 'benefit'", (kid,)
    ).fetchone() == {"recorded_by": "hidden-f2-actor"}


def test_the_account_check_recomputes_from_the_tables_and_counts_only_live_families_of_the_school(school):
    c, s = school
    fam, undone, none = (fee_rows.a_family(c, s) for _ in range(3))
    _charge(c, s, fam, None, "late_fee", "Late fee", 100000, note="made up")
    _charge(c, s, fam, None, "late_fee", "Late fee", 188500, note="made up")
    fee_rows.a_payment(c, s, fam, 88500, DUE1)
    wrong = _charge(c, s, undone, None, "late_fee", "Late fee", 5000, note="made up")
    _charge(c, s, undone, None, "reversal", "Reversal", -5000, reverses=wrong, note="typed wrong")
    other = c.execute("insert into tenant (slug, name) values ('f2-other', 'Other') returning id").fetchone()[
        "id"
    ]
    of = c.execute("insert into family (tenant_id) values (%s) returning id", (other,)).fetchone()["id"]
    plan = c.execute("select id from fee_plan where tenant_id = %s", (other,)).fetchone()["id"]
    c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, kind, label, amount, due_on, note, recorded_by)"
        " values (%s, %s, %s, 'late_fee', 'Late fee', 7000, %s, 'made up', 'a test')",
        (other, plan, of, DUE1),
    )
    assert ledger.check_balance(c, s["tenant"]) == (
        True,
        "PASS account-balance: 1 families, owed 288500, paid 88500, balance 200000",
    )
    c.execute(  # a view that says something else than the two tables
        "create or replace view fee_account with (security_invoker = true) as select f.tenant_id, f.id as family_id,"
        " 0::numeric(12, 2) as owed, 0::numeric(12, 2) as paid, 1::numeric(12, 2) as balance from family f"
    )
    ok, line = ledger.check_balance(c, s["tenant"])
    assert not ok and line.startswith("FAIL account-balance:")
    assert str(none) not in line and str(fam) not in line


@pytest.mark.parametrize(
    "plant",
    [
        "drop trigger fee_payment_append_only on fee_payment",
        "drop trigger fee_charge_append_only on fee_charge",
        "grant update on fee_payment to app_engine",
        "grant delete on fee_charge to app_web",
        "alter table fee_payment disable trigger fee_payment_reversal;"
        " insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reverses, note, recorded_by)"
        " select tenant_id, family_id, -1, paid_on, route, id, 'planted', 'a test' from fee_payment",
    ],
)
def test_the_never_changed_check_fails_on_each_planted_fault(school, plant):
    c, s = school
    fam = fee_rows.a_family(c, s)
    fee_rows.a_payment(c, s, fam, 5000, DUE1)
    assert ledger.check_never_changed(c, s["tenant"])[0]
    for statement in plant.split(";"):
        c.execute(statement)
    ok, line = ledger.check_never_changed(c, s["tenant"])
    assert not ok and line.startswith("FAIL payments-never-changed:")


def test_the_cheque_check_sees_a_bounce_reversed_once_and_fails_on_a_bounce_with_none(school):
    c, s = school
    fam = fee_rows.a_family(c, s)
    cheque = fee_rows.a_payment(c, s, fam, 70000, DUE1, "cheque", "000123")
    c.execute(
        "insert into fee_cheque_event (tenant_id, payment_id, event, on_date, recorded_by)"
        " values (%s, %s, 'bounced', '2027-03-25', 'a test')",
        (s["tenant"], cheque),
    )
    assert ledger.check_cheques(c, s["tenant"]) == (
        True,
        "PASS cheques: 1 recorded, 0 cleared, 1 bounced and back on the balance, 0 waiting",
    )
    assert (
        c.execute("select count(*) as n from fee_payment where reverses = %s", (cheque,)).fetchone()["n"] == 1
    )
    c.execute("alter table fee_cheque_event disable trigger fee_cheque_check")
    c.execute("alter table fee_cheque_event disable trigger fee_cheque_bounced")
    lost = fee_rows.a_payment(c, s, fam, 100, DUE1, "cheque", "000124")
    c.execute(
        "insert into fee_cheque_event (tenant_id, payment_id, event, on_date, recorded_by)"
        " values (%s, %s, 'bounced', '2027-03-26', 'a test')",
        (s["tenant"], lost),
    )
    ok, line = ledger.check_cheques(c, s["tenant"])
    assert not ok and line.startswith("FAIL cheques:")


def test_the_pay_in_full_check_fails_on_a_benefit_over_five_percent_or_a_family_that_had_not_paid(school):
    c, s = school
    big, unpaid, good = (fee_rows.a_family(c, s) for _ in range(3))
    big_kid, unpaid_kid, good_kid = _g3(c, s, big), _g3(c, s, unpaid), _g3(c, s, good)
    fee_rows.a_payment(c, s, good, 156750, DUE1)
    _charge(c, s, good, good_kid, "benefit", "Pay-in-full benefit", -8250, benefit="pay_in_full")
    assert ledger.check_pay_in_full(c, s["tenant"])[0]
    fee_rows.a_payment(c, s, unpaid, 156750, date(2027, 3, 21))  # a day late
    _charge(c, s, unpaid, unpaid_kid, "benefit", "Pay-in-full benefit", -8250, benefit="pay_in_full")
    ok, line = ledger.check_pay_in_full(c, s["tenant"])
    assert not ok and line.startswith("FAIL pay-in-full:")
    # the late family's line is put right (reversed): back to pass; now one whose benefit is too big
    first = c.execute(
        "select id from fee_charge where child_id = %s and benefit = 'pay_in_full'", (unpaid_kid,)
    ).fetchone()
    _charge(c, s, unpaid, unpaid_kid, "reversal", "Reversal", 8250, reverses=first["id"], note="paid late")
    assert ledger.check_pay_in_full(c, s["tenant"])[0]
    fee_rows.a_payment(c, s, big, 170000, DUE1)
    _charge(c, s, big, big_kid, "benefit", "Pay-in-full benefit", -8251, benefit="pay_in_full")
    ok, line = ledger.check_pay_in_full(c, s["tenant"])
    assert not ok and line.startswith("FAIL pay-in-full:")
