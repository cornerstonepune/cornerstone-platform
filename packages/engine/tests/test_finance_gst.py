"""GST invoices and credit notes (supabase/migrations/20270609090000_finance_gst.sql, ADR 0287): nothing waits until the business is taxable and its
entity's switch is on for the charge's month; the tax is inside the fee and adds up to the paisa; numbers have no gap; an invoice is never changed
and is undone once; the tax leaves income; only an owner opens any of it. Rows are made up and rolled back."""

import os
import uuid
from decimal import Decimal

import psycopg.errors
import pytest

from engine.core import db
from tests import rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

GSTIN = "27AAAAA0000A1Z5"
ISSUE = "select public.finance_invoices_issue(%s, %s, %s, %s) as n"


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


@pytest.fixture
def s(c):
    """An owner asking, a new entity that runs transport, a family with one child, and this month."""
    t = rows.tenant(c)
    rows.asking_as(c, rows.a_person(c, "fingst-owner@cornerstone.test", role="owner"))
    entity = c.execute(
        "select public.finance_entity_save(null, %s, null) as id",
        (f"Made Up {uuid.uuid4().hex[:6]} Pvt Ltd",),
    ).fetchone()["id"]
    c.execute("select public.finance_business_save('transport', %s, true, 'a test')", (entity,))
    m = c.execute("select date_trunc('month', internal.school_day(%s, now()))::date as m", (t,)).fetchone()[
        "m"
    ]
    plan = c.execute(
        "select id from fee_plan where tenant_id = %s order by starts_on limit 1", (t,)
    ).fetchone()["id"]
    family = c.execute("insert into family (tenant_id) values (%s) returning id", (t,)).fetchone()["id"]
    return {
        "tenant": t,
        "entity": entity,
        "month": m,
        "plan": plan,
        "family": family,
        "child": rows.a_child(c),
    }


def charge(c, s, amount, reverses=None, kind="service", month=None):
    month = month or s["month"]
    made = c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, benefit, label, amount, due_on, service_month, reverses, note, recorded_by)"
        " values (%s, %s, %s, %s, %s, %s, %s, 'Made-up bus', %s, %s, %s, %s, 'a test', 'a test') returning id",
        (
            s["tenant"], s["plan"], s["family"], s["child"], kind, "transport" if kind == "service" else None,
            "referral" if kind == "benefit" else None, amount, month, month if kind == "service" else None, reverses,
        ),
    ).fetchone()["id"]  # fmt: skip
    if kind != "reversal":
        c.execute(
            "insert into pii.finance_tag (tenant_id, charge_id, business, entity_id) values (%s, %s, 'transport', %s)",
            (s["tenant"], made, s["entity"]),
        )
    return made


def gst_on(c, s, number=GSTIN):
    c.execute(
        "select public.finance_switch_set(%s, 'gst', true, %s, %s, 'a test')",
        (s["entity"], s["month"], number),
    )


def ready(c, s):
    gst_on(c, s)
    c.execute(
        "select public.finance_gst_entity_set(%s, '1 Made-up Road, Pune 411001', 'zzq')", (s["entity"],)
    )
    c.execute("select public.finance_gst_business_set('transport', '996411', 18, 'a test accountant')")


def gst(c, s, month=None):
    got = c.execute("select public.finance_gst_get(%s) as g", (month or s["month"],)).fetchone()["g"]
    mine = str(s["entity"])
    return (
        [w for w in got["waiting"] if w["entity_id"] == mine],
        [i for i in got["invoices"] if i["entity_id"] == mine],
    )


def refused(c, sql, args, words, error=psycopg.errors.RaiseException):
    c.execute("savepoint s")
    with pytest.raises(error, match=words):
        c.execute(sql, args)
    c.execute("rollback to savepoint s")


def test_nothing_waits_until_the_switch_is_on_and_then_says_what_is_missing(c, s):
    earlier = c.execute("select (%s::date - interval '1 month')::date as m", (s["month"],)).fetchone()["m"]
    charge(c, s, 1180, month=earlier)
    charge(c, s, 1180)
    assert gst(c, s) == ([], [])
    refused(c, ISSUE, (s["entity"], s["month"], 0, 0), "nothing is ready")
    gst_on(c, s)
    # the month before the switch never carries tax
    (w,) = gst(c, s)[0]
    assert (w["problem"], w["tax"]) == ("rate", None)
    c.execute("select public.finance_gst_business_set('transport', '996411', 18, 'a test accountant')")
    assert gst(c, s)[0][0]["problem"] == "entity"
    refused(c, ISSUE, (s["entity"], s["month"], 1, 180), "nothing is ready")
    c.execute("select public.finance_gst_entity_set(%s, '1 Made-up Road', 'ZZQ')", (s["entity"],))
    assert (gst(c, s)[0][0]["problem"], gst(c, s)[0][0]["tax"]) == (None, 180)
    # not taxable any more: nothing waits
    c.execute(
        "select public.finance_business_save('transport', %s, false, 'the accountant said so')",
        (s["entity"],),
    )
    assert gst(c, s)[0] == []


def test_invoices_are_numbered_kept_and_undone_once(c, s):
    ready(c, s)
    a, b = charge(c, s, 1180), charge(c, s, Decimal("999.99"))
    waiting, _ = gst(c, s)
    tax = sum(Decimal(str(w["tax"])) for w in waiting)
    refused(c, ISSUE, (s["entity"], s["month"], 1, tax), "the list changed")
    refused(c, ISSUE, (s["entity"], s["month"], 2, tax + 1), "the list changed")
    assert c.execute(ISSUE, (s["entity"], s["month"], 2, tax)).fetchone()["n"] == 2
    waiting, made = gst(c, s)
    assert waiting == []
    fy = c.execute(
        "select internal.financial_year(internal.school_day(%s, now())) as y", (s["tenant"],)
    ).fetchone()["y"]
    assert sorted(i["number"] for i in made) == [f"ZZQ/{fy}/0001", f"ZZQ/{fy}/0002"]
    for i in made:
        total = Decimal(str(i["taxable"])) + 2 * Decimal(str(i["cgst"]))
        assert (total, i["cgst"], i["gstin"]) == (Decimal(str(i["total"])), i["sgst"], GSTIN)
        assert abs(Decimal(str(i["taxable"])) * Decimal("0.18") - 2 * Decimal(str(i["cgst"]))) <= Decimal(
            "0.01"
        )
    first = next(i for i in made if i["total"] == 1180)
    refused(c, "update pii.finance_invoice set total = 1 where id = %s", (first["id"],), "never changed")
    refused(c, "delete from pii.finance_invoice where id = %s", (first["id"],), "never changed")
    # an invoiced charge stays where it is, but its campus may be put right
    move = "select public.finance_tag_set('charge', %s, %s, (select id from campus where tenant_id = %s limit 1), %s, 'a test')"
    refused(c, move, (a, "daycare", s["tenant"], s["entity"]), "credit note first")
    c.execute(move, (a, "transport", s["tenant"], s["entity"]))
    # a charge reversed by the office waits for its credit note; a new rate or address does not reach an old invoice
    c.execute("select public.finance_gst_business_set('transport', '9964', 5, 'a new rate')")
    charge(c, s, -1180, reverses=a, kind="reversal")
    (w,) = gst(c, s)[0]
    assert (w["kind"], w["tax"]) == ("credit", 180)
    assert c.execute(ISSUE, (s["entity"], s["month"], 1, -180)).fetchone()["n"] == 1
    note = next(i for i in gst(c, s)[1] if i["kind"] == "credit")
    assert (note["number"], note["against"]["number"], note["rate"], note["total"]) == (
        f"ZZQ/{fy}/C0001",
        first["number"],
        18,
        1180,
    )
    # one issued wrongly is undone once, and its charge waits again at the new rate
    second = next(i for i in made if i["id"] != first["id"])
    undo = "select public.finance_invoice_undo(%s, %s)"
    refused(c, undo, (second["id"], " "), "say why")
    c.execute(undo, (second["id"], "Wrong rate"))
    refused(c, undo, (second["id"], "again"), "already has its credit note")
    refused(c, undo, (note["id"], "a note"), "not found")
    (w,) = gst(c, s)[0]
    assert (w["charge_id"], w["rate"]) == (str(b), 5)
    c.execute(ISSUE, (s["entity"], s["month"], 1, Decimal(str(w["tax"]))))
    assert sorted(i["number"] for i in gst(c, s)[1] if i["kind"] == "invoice")[-1] == f"ZZQ/{fy}/0003"


def test_what_the_rule_does_not_let_the_console_issue_is_said_and_left(c, s):
    ready(c, s)
    charge(c, s, 118000)
    assert gst(c, s)[0][0]["problem"] == "address"
    charge(c, s, 1180)
    assert sorted(str(w["problem"]) for w in gst(c, s)[0]) == ["None", "address"]
    charge(c, s, -100, kind="benefit")
    assert {w["problem"] for w in gst(c, s)[0]} == {"discount"}
    refused(c, ISSUE, (s["entity"], s["month"], 2, 180), "nothing is ready")


def test_a_wrong_gstin_or_a_far_month_issues_nothing(c, s):
    ready(c, s)
    charge(c, s, 1180)
    gst_on(c, s, "not a gstin")
    refused(c, ISSUE, (s["entity"], s["month"], 1, 180), "GSTIN")
    far = "select public.finance_invoices_issue(%s, (%s::date + interval '2 months')::date, 1, 180)"
    refused(c, far, (s["entity"], s["month"]), "this month")


def test_the_tax_is_not_income_and_no_words_of_it_reach_the_change_log(c, s):
    ready(c, s)
    charge(c, s, 1180)
    c.execute(ISSUE, (s["entity"], s["month"], 1, 180))
    got = c.execute(
        "select public.finance_pnl_get(%s, %s, %s) as g", (s["month"], s["month"], s["entity"])
    ).fetchone()["g"]
    assert {(x["what"], x["amount"]) for x in got} == {
        ("Monthly services", 1180),
        ("GST in these fees, owed to the government", -180),
    }
    kept = c.execute(
        "select string_agg(l::text, ' ') as t from change_log l where tenant_id = %s", (s["tenant"],)
    )
    words = kept.fetchone()["t"]
    assert GSTIN not in words and "Made-up Road" not in words


@pytest.mark.parametrize("role", ["educator", "coordinator", "office"])
def test_nobody_but_an_owner_opens_or_writes_any_of_it(c, s, role):
    ready(c, s)
    rows.asking_as(c, rows.a_person(c, f"fingst-{role}@cornerstone.test", role=role))
    no = psycopg.errors.InsufficientPrivilege
    refused(c, "select public.finance_gst_get(null)", (), "only a founder", no)
    refused(c, "select public.finance_gst_entity_set(%s, 'x', 'X')", (s["entity"],), "only a founder", no)
    refused(
        c, "select public.finance_gst_business_set('transport', '9964', 5, 'x')", (), "only a founder", no
    )
    refused(c, ISSUE, (s["entity"], s["month"], 1, 1), "only a founder", no)
    refused(c, "select public.finance_invoice_undo(%s, 'x')", (s["entity"],), "only a founder", no)


def test_after_gst_goes_off_what_it_covered_is_still_invoiced_and_credited(c, s):
    """The switch goes on last month and off this one: the rows are written as the door would have, since no month over can be set."""
    ready(c, s)
    earlier = c.execute("select (%s::date - interval '1 month')::date as m", (s["month"],)).fetchone()["m"]
    owner = c.execute("select internal.finance_founder() as id").fetchone()["id"]
    for on, month in ((True, earlier), (False, s["month"])):
        c.execute(
            "insert into pii.finance_switch (tenant_id, entity_id, item, is_on, from_month, registration_no, set_by) values (%s, %s, 'gst', %s, %s, %s, %s)",
            (s["tenant"], s["entity"], on, month, GSTIN, owner),
        )
    a = charge(c, s, 1180, month=earlier)
    charge(c, s, 1180)
    assert c.execute(ISSUE, (s["entity"], s["month"], 1, 180)).fetchone()["n"] == 1
    assert gst(c, s)[1][0]["gstin"] == GSTIN
    charge(c, s, -1180, reverses=a, kind="reversal")
    charge(c, s, 590, month=earlier)
    assert c.execute(ISSUE, (s["entity"], s["month"], 2, -90)).fetchone()["n"] == 2


def test_a_fee_before_gst_starts_waits_and_one_no_entity_covers_is_counted(c, s):
    ready(c, s)
    later = c.execute("select (%s::date + interval '1 month')::date as m", (s["month"],)).fetchone()["m"]
    left = "select (public.finance_gst_get(%s) ->> 'left_out')::int as n"
    was = c.execute(left, (s["month"],)).fetchone()["n"]
    other = c.execute(
        "select public.finance_entity_save(null, 'Made Up Other Trust', null) as id"
    ).fetchone()["id"]
    refused(c, "select public.finance_gst_entity_set(%s, 'x', 'ZZQ')", (other,), "another entity uses")
    a = charge(c, s, 1180)
    c.execute("select public.finance_tag_set('charge', %s, 'transport', null, %s, 'a test')", (a, other))
    assert c.execute(left, (s["month"],)).fetchone()["n"] == was + 1
    c.execute("select public.finance_switch_set(%s, 'gst', true, %s, %s, 'a test')", (other, later, GSTIN))
    c.execute("select public.finance_gst_entity_set(%s, 'x', 'ZZR')", (other,))
    b = charge(c, s, 1180, month=later)
    c.execute("select public.finance_tag_set('charge', %s, 'transport', null, %s, 'a test')", (b, other))
    got = c.execute("select public.finance_gst_get(%s) as g", (later,)).fetchone()["g"]["waiting"]
    assert [w["problem"] for w in got if w["entity_id"] == str(other)] == ["early"]
