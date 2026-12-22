"""ADR 0283: a payment for daycare and clubs clears those first, even with older school fees unpaid; what it leaves over, and every
other payment, goes to the oldest charge as before. Every person is made up; rolled back."""

import json
import os
from datetime import date

import pytest

from engine.core import db
from engine.fees import care
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

JAN = date(2027, 1, 1)
WEEK = json.dumps([{"weekday": d, "starts_at": "13:00", "ends_at": "16:00"} for d in range(1, 6)])


@pytest.fixture
def owing(monkeypatch):
    """A family with Rs 60,000 of school fees due 1 Dec and January daycare (Rs 6,000 due 31 Dec)."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["plan"] = c.execute(
            "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,"
            " late_fee_per_day, referral_amount, switching_months, match_days, rules)"
            " values (%s, 'care payment', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied') returning id",
            (s["tenant"],),
        ).fetchone()["id"]
        c.execute(
            "insert into config (tenant_id, key, value) values (%s, 'fees.receipts', %s)"
            " on conflict (tenant_id, key) do update set value = excluded.value",
            (s["tenant"], json.dumps({"from": "2026-12-01"})),
        )
        s["family"] = fee_rows.a_family(c, s)
        s["kid"] = fee_rows.a_child(c, s, s["family"], "N", birthday=date(2022, 8, 3))
        c.execute(
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, label, amount, due_on, recorded_by)"
            " values (%s, %s, %s, %s, 'instalment', 1, 'Older fee', 60000, '2026-12-01', 'a test')",
            (s["tenant"], s["plan"], s["family"], s["kid"]),
        )
        c.execute(
            "select care_book(%s, %s, %s, %s, %s::jsonb, 'a test', true)",
            (s["tenant"], s["kid"], s["neev"], JAN, WEEK),
        )
        yield c, s
        c.rollback()


def pay(c, s, amount, on, covers=None, plan=None):
    return c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by, covers, plan_id)"
        " values (%s, %s, %s, %s, 'transfer', 'U281', 'a test', %s, %s) returning id, receipt_applied",
        (s["tenant"], s["family"], amount, on, covers, plan),
    ).fetchone()


def left(c, s, upto="infinity"):
    got = c.execute(
        "select care, sum(left_to_pay) as n from fee_lines_left(%s, %s) group by care", (upto, s["family"])
    )
    return {("care" if r["care"] else "school"): int(r["n"]) for r in got}


def desk(c, s, today):
    (r,) = [x for x in care.month(c, s["tenant"], JAN, today)["rows"] if x["child_id"] == str(s["kid"])]
    return r["payment"], r["late_fee"], r["not_enlisted"]


def test_a_payment_for_daycare_clears_daycare_and_the_school_fee_stays_due(owing):
    c, s = owing
    made = pay(c, s, 6000, date(2026, 12, 22), "care")
    assert left(c, s) == {"care": 0, "school": 60000}
    assert desk(c, s, date(2027, 1, 12)) == ("Paid", 0, False)
    assert [int(x["amount"]) for x in made["receipt_applied"]] == [6000]
    assert made["receipt_applied"][0]["due_on"] == "2026-12-31"


def test_the_same_money_not_marked_goes_to_the_oldest_charge(owing):
    c, s = owing
    pay(c, s, 6000, date(2026, 12, 22))
    assert left(c, s) == {"care": 6000, "school": 54000}
    assert desk(c, s, date(2027, 1, 12)) == ("Not paid", 700, True)


def test_what_a_daycare_payment_leaves_over_goes_to_the_oldest_charge(owing):
    c, s = owing
    made = pay(c, s, 7000, date(2026, 12, 22), "care")
    assert left(c, s) == {"care": 0, "school": 59000}
    assert [int(x["amount"]) for x in made["receipt_applied"]] == [6000, 1000]


def test_a_part_payment_leaves_the_rest_of_daycare_owed(owing):
    c, s = owing
    pay(c, s, 2500, date(2026, 12, 22), "care")
    assert left(c, s) == {"care": 3500, "school": 60000}
    assert desk(c, s, date(2027, 1, 12))[0] == "Not paid"


def test_beside_other_payments_every_rupee_is_counted_once(owing):
    c, s = owing
    pay(c, s, 10000, date(2026, 12, 2))
    pay(c, s, 6000, date(2026, 12, 22), "care")
    later = pay(c, s, 50000, date(2026, 12, 23), plan=s["plan"])
    assert left(c, s) == {"care": 0, "school": 0}
    assert [(x["label"], int(x["amount"])) for x in later["receipt_applied"]] == [("Older fee", 50000)]
    pay(c, s, 500, date(2026, 12, 24))
    got = c.execute(
        "select (select sum(paid) from fee_due_steps('infinity', %(f)s)) as steps, (select paid from fee_account where family_id = %(f)s)"
        " as account, (select sum(paid) from fee_due_parts('infinity', %(f)s)) as parts",
        {"f": s["family"]},
    ).fetchone()
    assert got["steps"] == got["account"] == got["parts"] == 66500


@pytest.mark.parametrize(("covers", "care_paid", "school_paid"), [("care", 6000, 0), (None, 0, 6000)])
def test_the_founders_books_put_it_in_the_same_business(owing, covers, care_paid, school_paid):
    c, s = owing
    made = pay(c, s, 6000, date(2026, 12, 22), covers)
    got = c.execute(
        "select coalesce(sum(s.amount) filter (where c.care_booking_id is not null), 0) as care,"
        " coalesce(sum(s.amount) filter (where c.care_booking_id is null), 0) as school"
        " from pii.finance_split s join fee_charge c on c.id = s.charge_id where s.payment_id = %s",
        (made["id"],),
    ).fetchone()
    assert (got["care"], got["school"]) == (care_paid, school_paid)


def test_reversed_it_counts_for_nothing(owing):
    c, s = owing
    made = pay(c, s, 6000, date(2026, 12, 22), "care")
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " values (%s, %s, -6000, '2026-12-23', 'transfer', 'U281', %s, 'bounced', 'a test')",
        (s["tenant"], s["family"], made["id"]),
    )
    assert left(c, s) == {"care": 6000, "school": 60000}


def test_the_late_fee_reads_the_payment_by_its_day(owing):
    c, s = owing
    pay(c, s, 6000, date(2027, 1, 7), "care")
    assert desk(c, s, date(2027, 1, 9)) == ("Paid", 300, False)


def test_a_claim_for_daycare_accepted_is_a_payment_for_daycare(owing):
    c, s = owing
    parent = c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'mother') returning id",
        (s["tenant"], s["family"]),
    ).fetchone()["id"]
    claim = c.execute(
        "select pii.parent_claim_payment(%s, 6000, '2026-12-20', '435912887104', gen_random_uuid(), 'care') as id",
        (parent,),
    ).fetchone()["id"]
    c.execute("select payment_claim_decide(%s, %s, true, 6000, null, 'a test')", (s["tenant"], claim))
    got = c.execute("select covers from fee_payment where family_id = %s", (s["family"],)).fetchall()
    assert [r["covers"] for r in got] == ["care"]
    assert left(c, s) == {"care": 0, "school": 60000}


def test_a_month_already_paid_does_not_take_the_next_months_money(owing):
    c, s = owing
    c.execute(
        "select care_book(%s, %s, %s, %s, %s::jsonb, 'a test', true)",
        (s["tenant"], s["kid"], s["neev"], date(2026, 12, 1), WEEK),
    )  # due 30 Nov, before the school fee
    pay(c, s, 6000, date(2026, 11, 28))
    made = pay(c, s, 6000, date(2026, 12, 22), "care")
    assert left(c, s) == {"care": 0, "school": 60000}
    assert desk(c, s, date(2027, 1, 12)) == ("Paid", 0, False)
    assert [(int(x["amount"]), x["due_on"]) for x in made["receipt_applied"]] == [(6000, "2026-12-31")]
