"""ADR 0296: school fees, transport, daycare and clubs are kept apart: a payment for one never pays another while that one is owed, one
transfer for several is a payment and a receipt for each, and what was recorded before counts as it did. Made-up people; rolled back."""

import json
import os
from datetime import date
from decimal import Decimal

import pytest

from engine.core import db
from engine.fees import care, receipt_pdf, receipts, remind
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

JAN = date(2027, 1, 1)
WEEK = json.dumps([{"weekday": d, "starts_at": "13:00", "ends_at": "16:00"} for d in range(1, 6)])


@pytest.fixture
def owing(monkeypatch):
    """A family with Rs 60,000 of school fees due 1 Dec, Rs 6,500 of transport due 5 Dec, January daycare (Rs 6,000 due 31 Dec)."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        s["plan"] = c.execute(
            "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent, benefit_cap,"
            " late_fee_per_day, referral_amount, switching_months, match_days, rules)"
            " values (%s, 'by service', '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied') returning id",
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
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, instalment_seq, label, amount, due_on, recorded_by)"
            " values (%(t)s, %(p)s, %(f)s, %(k)s, 'instalment', null, 1, 'Term 1', 60000, '2026-12-01', 'a test'),"
            " (%(t)s, %(p)s, %(f)s, %(k)s, 'service', 'transport', null, 'Bus', 6500, '2026-12-05', 'a test')",
            {"t": s["tenant"], "p": s["plan"], "f": s["family"], "k": s["kid"]},
        )
        c.execute(
            "select care_book(%s, %s, %s, %s, %s::jsonb, 'a test', true)",
            (s["tenant"], s["kid"], s["neev"], JAN, WEEK),
        )
        yield c, s
        c.rollback()


def add(c, s, amount, covers=None, plan=None, on=date(2026, 12, 22), family=None):
    return c.execute(
        "select fee_payment_add(%s, %s, %s, %s, 'transfer', 'U296-1', null, null, 'a test', %s, %s) as id",
        (s["tenant"], family or s["family"], amount, on, plan, covers),
    ).fetchone()["id"]


def left(c, s):
    got = c.execute(
        "select service, sum(left_to_pay) as n from fee_lines_left('infinity', %s) group by service",
        (s["family"],),
    )
    return {r["service"]: int(r["n"]) for r in got}


def rows(c, lead):
    return c.execute(
        "select id, covers, amount::int as amount, receipt_no, receipt_applied, receipt_balance_after::int as after, part_of"
        " from fee_payment where id = %(p)s or part_of = %(p)s order by (part_of is not null), receipt_seq",
        {"p": lead},
    ).fetchall()


@pytest.mark.parametrize(
    ("covers", "amount", "want"),
    [
        ("transport", 6500, {"school": 60000, "transport": 0, "daycare": 6000}),
        ("care", 6000, {"school": 60000, "transport": 6500, "daycare": 0}),
        ("school", 60000, {"school": 0, "transport": 6500, "daycare": 6000}),
    ],
)
def test_a_payment_for_one_pays_that_one_and_no_other(owing, covers, amount, want):
    c, s = owing
    (one,) = rows(c, add(c, s, amount, covers))
    assert left(c, s) == want
    assert (one["covers"], one["after"]) == (covers, 0), "its receipt says nothing of the others"
    assert [int(x["amount"]) for x in one["receipt_applied"]] == [amount]


def test_one_transfer_for_all_three_is_a_payment_and_a_receipt_for_each(owing):
    c, s = owing
    lead = add(c, s, 72500)
    got = rows(c, lead)
    assert {r["covers"]: r["amount"] for r in got} == {"school": 60000, "transport": 6500, "care": 6000}
    assert len({r["receipt_no"] for r in got}) == 3
    assert all(sum(int(x["amount"]) for x in r["receipt_applied"]) == r["amount"] for r in got)
    assert [r["part_of"] for r in got] == [None, lead, lead]
    assert left(c, s) == {"school": 0, "transport": 0, "daycare": 0}
    assert c.execute("select fee_transfer_amount(%s) as n", (lead,)).fetchone()["n"] == 72500
    titles = [receipts.receipt(c, r["id"]) for r in got]
    assert {receipt_pdf.TITLES[t.covers or ""] for t in titles} == set(receipt_pdf.TITLES.values())
    assert all(receipt_pdf.TITLES[t.covers or ""] in receipt_pdf.body(t) for t in titles)


def test_a_transfer_short_of_all_of_it_pays_the_oldest_first(owing):
    c, s = owing
    got = rows(c, add(c, s, 62000))
    assert {r["covers"]: (r["amount"], r["after"]) for r in got} == {
        "school": (60000, 0),
        "transport": (2000, 4500),
    }
    assert left(c, s) == {"school": 0, "transport": 4500, "daycare": 6000}


def test_no_payment_is_recorded_for_a_family_of_another_school(owing, monkeypatch):
    c, s = owing
    other = fee_rows.a_fee_school(c, monkeypatch)
    assert add(c, s, 100, family=fee_rows.a_family(c, other)) is None


def test_a_payment_from_before_keeps_its_receipt_and_its_place(owing):
    """Rows recorded before this never said what they were for: the receipt keeps its title and lines; the view reads its services."""
    c, s = owing
    old = c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by)"
        " values (%s, %s, 63000, '2026-12-10', 'transfer', 'OLD', 'a test') returning id",
        (s["tenant"], s["family"]),
    ).fetchone()["id"]
    assert left(c, s) == {"school": 0, "transport": 3500, "daycare": 6000}
    r = c.execute("select covers, services from fee_receipt where payment_id = %s", (old,)).fetchone()
    assert (r["covers"], sorted(r["services"])) == (None, ["school", "transport"])
    assert "FEE RECEIPT</p>" in receipt_pdf.body(receipts.receipt(c, old))


def test_a_daycare_receipt_from_before_keeps_its_title(owing):
    """From 22 Dec a payment could already say `care`, and its receipt's balance was the whole family's (ADR 0283)."""
    c, s = owing
    c.execute("alter table fee_payment disable trigger user")
    old = c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, recorded_by, covers, receipt_no, receipt_fy, receipt_seq,"
        " receipt_words, receipt_applied, receipt_balance_after) values (%s, %s, 6000, '2026-12-23', 'transfer', 'a test', 'care',"
        " 'CS/26-27/0900', '26-27', 900, 'x', '[]', 66500) returning id",
        (s["tenant"], s["family"]),
    ).fetchone()["id"]
    c.execute("alter table fee_payment enable trigger user")
    r = c.execute("select covers, services from fee_receipt where payment_id = %s", (old,)).fetchone()
    assert (r["covers"], r["services"]) == (None, ["care"])


def test_a_payment_marked_for_a_year_put_right_stays_where_it_was(owing):
    """ "Everything in <year>": no `covers`, the year named: the bus it had paid stays paid."""
    c, s = owing
    add(c, s, 66500, plan=s["plan"])
    assert left(c, s) == {"school": 0, "transport": 0, "daycare": 6000}


def test_the_parents_accounts_add_up_to_the_familys(owing):
    c, s = owing
    parent = c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'mother') returning id",
        (s["tenant"], s["family"]),
    ).fetchone()["id"]
    add(c, s, 10000, "school")
    add(c, s, 6500, "transport")
    got = {
        r["service"]: (int(r["owed"]), int(r["paid"]))
        for r in c.execute("select * from pii.parent_fee_accounts(%s)", (parent,))
    }
    assert got == {"school": (60000, 10000), "transport": (6500, 6500), "daycare": (6000, 0)}
    whole = c.execute("select owed, paid from fee_account where family_id = %s", (s["family"],)).fetchone()
    assert (sum(o for o, _ in got.values()), sum(p for _, p in got.values())) == (
        whole["owed"],
        whole["paid"],
    )


def test_a_parents_claim_for_all_of_it_is_accepted_as_a_payment_for_each(owing):
    c, s = owing
    parent = c.execute(
        "insert into parent (tenant_id, family_id, relation) values (%s, %s, 'mother') returning id",
        (s["tenant"], s["family"]),
    ).fetchone()["id"]
    claim = c.execute(
        "select pii.parent_claim_payment(%s, 72500, '2026-12-22', 'UTR296', gen_random_uuid(), null) as id",
        (parent,),
    ).fetchone()["id"]
    lead = c.execute(
        "select payment_claim_decide(%s, %s, true, null, null, 'a test') as id", (s["tenant"], claim)
    ).fetchone()["id"]
    assert [r["covers"] for r in rows(c, lead)] and len(rows(c, lead)) == 3
    assert care.check_claims(c, s["tenant"])[0]


def test_a_reminder_says_each_apart_only_when_there_is_more_than_one():
    day = date(2026, 12, 1)
    school = remind.Line("Arjun", "Term 2", Decimal(60000), day, "school", Decimal(50000))
    bus = remind.Line("Arjun", "Bus", Decimal(6500), day, "transport", Decimal(6500))
    both = remind.message("Asha", ["Arjun"], [bus, school], Decimal(56500))
    assert (
        "School fees\n- Arjun: Term 2 ₹60,000\n- School fees due: ₹50,000\n\nTransport\n- Arjun: Bus ₹6,500\n- Transport due: ₹6,500\n\n"
        "- Balance due: ₹56,500" in both
    )
    assert "School fees due" not in remind.message("Asha", ["Arjun"], [school], Decimal(50000))
