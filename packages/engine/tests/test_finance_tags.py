"""What each charge, claim and payment says of itself (supabase/migrations/20270603090000_finance_tags.sql, ADR 0282): the database
tags a charge with its business and campus as it is made, whoever makes it; a payment's split is kept, always adds up to the payment,
and in a family never says more is paid than fee_due_steps does; a later charge, a benefit and a reversal move money only by adding
rows; only an owner reads or moves a tag. A school and people of its own, rolled back."""

import os
import random
from datetime import date, timedelta
from decimal import Decimal

import psycopg.errors
import pytest

from engine.core import db
from tests import fee_rows, rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

DUE = date(2027, 6, 5)


@pytest.fixture
def c():
    with db.connect() as conn:
        yield conn
        conn.rollback()


@pytest.fixture
def s(c, monkeypatch):
    return fee_rows.a_fee_school(c, monkeypatch)


def charge(c, s, family, child, amount, due=DUE, *, kind="instalment", reverses=None, transport=None):
    return c.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, instalment_seq, one_time_code, service, benefit,"
        " transport_place_id, service_month, label, amount, due_on, reverses, note, recorded_by)"
        " values (%s, %s, %s, %s, %s, %s, null, %s, %s, %s, %s, 'A made-up line', %s, %s, %s, 'a test', 'a test') returning id",
        (
            s["tenant"],
            s["plan"],
            family,
            child,
            kind,
            1 if kind == "instalment" else None,
            "transport" if kind == "service" else None,
            "sibling" if kind == "benefit" else None,
            transport,
            due.replace(day=1) if transport else None,
            amount,
            due,
            reverses,
        ),
    ).fetchone()["id"]


def a_ride(c, s, child):
    route = c.execute(
        "insert into transport_route (tenant_id, name, monthly_fee, recorded_by) values (%s, 'Made-up route', 6500, 'a test') returning id",
        (s["tenant"],),
    ).fetchone()["id"]
    return c.execute(
        "insert into transport_place (tenant_id, route_id, child_id, from_month, joined_by) values (%s, %s, %s, '2027-06-01', 'a test') returning id",
        (s["tenant"], route, child),
    ).fetchone()["id"]


def reverse_payment(c, s, p):
    c.execute(
        "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
        " select tenant_id, family_id, -amount, paid_on, route, reference, id, 'a test', 'a test' from fee_payment where id = %s",
        (p,),
    )


def tag(c, charge_id):
    return c.execute(
        "select business, campus_id, entity_id, why from pii.finance_tag where charge_id = %s order by seq desc limit 1",
        (charge_id,),
    ).fetchone()


def split(c, payment):
    """{charge (None: no charge yet): what this payment has paid for it}, as it stands."""
    return {
        r["charge_id"]: r["n"]
        for r in c.execute(
            "select charge_id, sum(amount) as n from pii.finance_split where payment_id = %s group by 1 having sum(amount) <> 0",
            (payment,),
        )
    }


def test_a_charge_is_tagged_as_it_is_made_and_its_reversal_with_it(c, s):
    family = fee_rows.a_family(c, s)
    child = fee_rows.a_child(c, s, family, "PG")
    fee, ride = charge(c, s, family, child, 1000), None
    ride = charge(c, s, family, child, 6500, kind="service", transport=a_ride(c, s, child))
    assert (tag(c, fee)["business"], tag(c, fee)["campus_id"]) == ("school", s["neev"])
    assert tag(c, ride)["business"] == "transport"
    back = charge(c, s, family, child, -6500, kind="reversal", reverses=ride)
    assert tag(c, back)["business"] == "transport"


def test_a_payment_says_what_it_paid_for_and_keeps_saying_it(c, s):
    family = fee_rows.a_family(c, s)
    child = fee_rows.a_child(c, s, family, "G1")
    first = charge(c, s, family, child, 1000)
    pay = fee_rows.a_payment(c, s, family, 1500, date(2027, 6, 1))
    assert split(c, pay) == {first: 1000, None: 500}
    # a charge that comes later takes the money waiting; the first is untouched, even by one due before it
    early = charge(c, s, family, child, 300, DUE - timedelta(days=30))
    assert split(c, pay) == {first: 1000, early: 300, None: 200}
    # a benefit on it gives money back to what is still owed; a reversed charge gives all of it back
    charge(c, s, family, child, -100, kind="benefit")
    assert sum(split(c, pay).values()) == 1500 and split(c, pay)[None] == 300
    charge(c, s, family, child, -1000, kind="reversal", reverses=first)
    assert split(c, pay) == {early: 200, None: 1300}
    # a reversed payment leaves nothing on any charge
    reverse_payment(c, s, pay)
    left = c.execute(
        "select coalesce(sum(s.amount), 0) as n from pii.finance_split s join fee_payment p on p.id = s.payment_id where p.family_id = %s"
        " group by s.charge_id",
        (family,),
    ).fetchall()
    assert all(r["n"] == 0 for r in left)


def test_a_corrected_payment_leaves_its_own_month_and_a_reversed_one_the_day_it_goes(c, s):
    family = fee_rows.a_family(c, s)
    child = fee_rows.a_child(c, s, family, "G1")
    charge(c, s, family, child, 9000)
    for note, months in (("Corrected: wrong number", {"2027-06"}), ("bounced", {"2027-06", "2027-08"})):
        p = fee_rows.a_payment(c, s, family, 5000, date(2027, 6, 2))
        c.execute(
            "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, reverses, note, recorded_by)"
            " select tenant_id, family_id, -amount, '2027-08-09', route, reference, id, %s, 'a test' from fee_payment where id = %s",
            (note, p),
        )
        got = c.execute(
            "select distinct to_char(s.on_date, 'YYYY-MM') as m from pii.finance_split s join fee_payment f on f.id = s.payment_id"
            " where %s in (f.id, f.reverses) and s.charge_id is not null",
            (p,),
        ).fetchall()
        assert {r["m"] for r in got} == months


@pytest.mark.parametrize("seed", range(12))
def test_whatever_happens_each_payment_adds_up_and_the_family_is_paid_as_its_page_says(c, s, seed):
    r = random.Random(seed)
    family = fee_rows.a_family(c, s)
    child = fee_rows.a_child(c, s, family, "G1")
    charges, pays = [], []
    for _ in range(25):
        do = r.random()
        if do < 0.45 or not charges:
            charges.append(
                charge(c, s, family, child, r.randint(1, 90) * 100, DUE + timedelta(days=r.randint(-60, 200)))
            )
        elif do < 0.75:
            pays.append(
                fee_rows.a_payment(
                    c, s, family, r.randint(1, 120) * 100, DUE + timedelta(days=r.randint(0, 9))
                )
            )
        elif do < 0.83:
            charge(c, s, family, child, -r.randint(1, 20) * 100, kind="benefit")
        elif do < 0.92 and pays:
            reverse_payment(c, s, pays.pop(r.randrange(len(pays))))
        elif charges:
            x = charges.pop(r.randrange(len(charges)))
            n = c.execute("select amount from fee_charge where id = %s", (x,)).fetchone()["amount"]
            charge(c, s, family, child, -n, kind="reversal", reverses=x)
        off = c.execute(
            "select p.id from fee_payment p left join pii.finance_split s on s.payment_id = p.id where p.family_id = %s"
            " group by p.id, p.amount having p.amount is distinct from sum(s.amount)",
            (family,),
        ).fetchall()
        assert off == []
        on = c.execute(
            "select coalesce(sum(s.amount), 0) as n from pii.finance_split s join fee_payment p on p.id = s.payment_id"
            " where p.family_id = %s and s.charge_id is not null",
            (family,),
        ).fetchone()["n"]
        steps = c.execute(
            "select coalesce(sum(least(paid, amount)), 0) as n, coalesce(sum(amount), 0) as owed from fee_due_steps('infinity', %s)",
            (family,),
        ).fetchone()
        assert on == steps["n"], steps
        over = c.execute(
            "select o.charge_id from internal.finance_owed(%s) o join pii.finance_split s on s.charge_id = o.charge_id"
            " group by 1, o.owed having sum(s.amount) > o.owed or sum(s.amount) < 0",
            (family,),
        ).fetchall()
        assert over == []


def test_a_split_or_a_tag_is_never_changed_and_goes_only_with_its_line(c, s):
    family = fee_rows.a_family(c, s)
    charge(c, s, family, fee_rows.a_child(c, s, family, "G1"), 1000)
    fee_rows.a_payment(c, s, family, 1000, date(2027, 6, 1))
    for sql in (
        "update pii.finance_split set amount = 1",
        "delete from pii.finance_split",
        "update pii.finance_tag set why = 'x'",
        "delete from pii.finance_tag",
    ):
        c.execute("savepoint s")
        with pytest.raises(psycopg.errors.RaiseException, match="never changed"):
            c.execute(sql)
        c.execute("rollback to savepoint s")


# ---------------------------------------------------------------- the founders' doors, in the test database's own school


@pytest.fixture
def ours(c):
    """The school the sign-in knows, with a plan and a campus of it, and an owner asking."""
    t = rows.tenant(c)
    who = rows.a_person(c, "fintag-owner@cornerstone.test", role="owner")
    rows.asking_as(c, who)
    plan = c.execute(
        "select id from fee_plan where tenant_id = %s order by starts_on desc limit 1", (t,)
    ).fetchone()["id"]
    campus = {r["name"]: r["id"] for r in c.execute("select id, name from campus where tenant_id = %s", (t,))}
    return {
        "tenant": t,
        "plan": plan,
        "year": rows.this_year(c, t),
        "gurukul": campus["Gurukul"],
        "neev": campus["Neev"],
    }


def books(c, month="2027-06-01"):
    return c.execute("select public.finance_books_get(%s) as g", (month,)).fetchone()["g"]["rows"]


SET = "select public.finance_tag_set(%s, %s, %s, %s, %s, %s)"


def test_the_first_entity_of_a_business_names_its_lines_and_a_later_one_only_the_new(c, ours):
    family = fee_rows.a_family(c, ours)
    child = fee_rows.a_child(c, ours, family, "G1")
    old = charge(c, ours, family, child, 1000)
    c.execute("delete from pii.finance_business where tenant_id = %s", (ours["tenant"],))
    a, b = (
        c.execute("select public.finance_entity_save(null, %s, null) as id", (n,)).fetchone()["id"]
        for n in ("Made Up A Limited", "Made Up B Limited")
    )
    c.execute("select public.finance_business_save('school', %s, false, 'its bank account')", (a,))
    assert tag(c, old)["entity_id"] == a
    c.execute("select public.finance_business_save('school', %s, false, 'a new contract')", (b,))
    new = charge(c, ours, family, child, 1000)
    assert (tag(c, old)["entity_id"], tag(c, new)["entity_id"]) == (a, b)


def test_a_founder_moves_a_charge_with_a_why_and_its_money_moves_with_it(c, ours):
    family = fee_rows.a_family(c, ours)
    line = charge(c, ours, family, fee_rows.a_child(c, ours, family, "G1"), 1234)
    fee_rows.a_payment(c, ours, family, 1234, date(2027, 6, 2))

    def daycare():
        return sum(Decimal(str(r["received"])) for r in books(c) if r["business"] == "daycare")

    before = daycare()
    c.execute("savepoint s")
    with pytest.raises(psycopg.errors.RaiseException, match="say why"):
        c.execute(SET, ("charge", line, "daycare", ours["neev"], None, " "))
    c.execute("rollback to savepoint s")
    c.execute(SET, ("charge", line, "daycare", ours["neev"], None, "it was a daycare month"))
    assert daycare() - before == 1234
    got = c.execute("select public.finance_lines_get('2027-06-01', 'daycare') as g").fetchone()["g"]
    assert next(x for x in got if x["id"] == str(line))["why"] == "it was a daycare month"


def test_a_claim_sent_back_no_longer_counts_so_filing_it_again_counts_once(c, ours):
    who = rows.a_person(c, "fintag-claimant@cornerstone.test", role="educator")

    def claimed():
        return sum(Decimal(str(r["claimed"])) for r in books(c))

    before = claimed()
    staff = c.execute(
        "select staff_id from pii.staff where email = %s", ("fintag-claimant@cornerstone.test",)
    ).fetchone()
    assert who and staff
    first, _ = (
        c.execute(
            "insert into expense (tenant_id, campus_id, claimant_id, spent_on, amount, vendor, category, rule_version)"
            " values (%s, %s, %s, '2027-06-04', 500, 'Made-up shop', 'Stationery & art supplies', 1) returning id",
            (ours["tenant"], ours["neev"], staff["staff_id"]),
        ).fetchone()["id"]
        for _ in range(2)
    )
    assert claimed() - before == 1000
    c.execute(
        "insert into approval (tenant_id, kind, target, decision, reason, by) values (%s, 'expense', %s, 'sent_back', 'no bill', 'a test')",
        (ours["tenant"], str(first)),
    )
    assert claimed() - before == 500


@pytest.mark.parametrize("role", ["founder", "coordinator", "office"])
def test_nobody_but_an_owner_reads_or_moves_a_line(c, ours, role):
    rows.asking_as(c, rows.a_person(c, f"fintag-{role}@cornerstone.test", role=role))
    for sql, args in (
        ("select public.finance_books_get(null)", ()),
        ("select public.finance_lines_get(null, null)", ()),
        (SET, ("charge", ours["plan"], "daycare", None, None, "a why")),
    ):
        c.execute("savepoint s")
        with pytest.raises(psycopg.errors.InsufficientPrivilege, match="only a founder"):
            c.execute(sql, args)
        c.execute("rollback to savepoint s")
