"""`engine fees carry-paid` (ADR 0177): the 2026-27 sheet's paid cells enter as charges of the copied plan, and what was
paid as one carried-in payment per family for that year; a second run adds nothing; a carried payment never gets a
receipt and the bank tally never proposes it. Every person is made up; rolled back."""

import os
from datetime import date
from decimal import Decimal

import pytest

from engine.fees import carry, carry_paid
from tests.test_fee_carry import DUE, YEAR, school  # noqa: F401  (the fixture)
from tests.test_fee_carry import _csv as _owed_csv

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

ON = date(2026, 6, 1)  # ADR 0177: paid lines and the payment are dated the year's start
HEAD = ",".join(carry_paid.COLUMNS)


def _csv(*rows: str) -> str:
    return "\n".join((HEAD, *rows)) + "\n"


def _load(c, text, **kw):
    rows, refused = carry_paid.read(text)
    counts, more = carry_paid.carry_paid(c, rows, YEAR, ON, by="a test", **kw)
    return counts, refused + more


def _paid_lines(c, child):
    return [
        (x["kind"], x["label"], x["amount"], x["due_on"], x["note"])
        for x in c.execute(
            "select kind, label, amount, due_on, note from fee_charge where child_id = %s and note like '%%, paid,%%'"
            " order by label",
            (child,),
        ).fetchall()
    ]


def _carried(c, family):
    return c.execute(
        "select amount, route, plan_id, paid_on, reference, note, receipt_no from fee_payment"
        " where family_id = %s and route = 'brought_forward'",
        (family,),
    ).fetchall()


def _year(c, family, plan):
    r = c.execute(
        "select owed, paid, balance from fee_year_account where family_id = %s and plan_id = %s",
        (family, plan),
    ).fetchone()
    return (r["owed"], r["paid"], r["balance"]) if r else None


def test_read_keeps_only_the_paid_cells_and_refuses_a_bad_one():
    rows, refused = carry_paid.read(
        _csv(
            '6,Arjun   Up,11000,yes,25000,YES,"75,000",no,50000,',
            "7,Riya Up,0,yes,25000,maybe,0,no,0,no",
            "8,,0,no,0,no,0,no,0,no",
        )
    )
    assert [(r.sheet_row, r.student, r.paid) for r in rows] == [
        (6, "Arjun Up", (Decimal(11000), Decimal(25000), Decimal(0), Decimal(0)))
    ]
    assert sorted(refused) == [(7, "bad paid"), (8, "no student")]


def test_read_names_a_missing_column():
    with pytest.raises(ValueError, match="2nd paid"):
        carry_paid.read("Sheet row,Student,OTF,OTF paid,Token,Token paid,1st,1st paid,2nd\n")


def test_a_dry_run_counts_and_writes_nothing(school):  # noqa: F811
    c, s = school
    counts, refused = _load(c, _csv("6,Arjun Up,11000,yes,25000,yes,75000,yes,50000,no"), dry_run=True)
    assert refused == []
    assert (counts["loaded"], counts["lines"], counts["payments"], counts["paid"]) == (1, 3, 1, 111000)
    assert _paid_lines(c, s["arjun"]) == [] and _carried(c, s["family"]) == []


def test_paid_cells_are_charged_and_carried_in_once_per_family_and_the_balance_is_what_is_still_owed(school):  # noqa: F811
    c, s = school
    # 7 Dec: the red (unpaid) cells, as ADR 0158 loaded them
    rows, _ = carry.read(_owed_csv("6,Arjun Up,0,0,0,50000,50000,0,", "7,Riya Up,0,0,0,0,0,0,"))
    carry.carry(c, rows, YEAR, DUE, by="a test")
    counts, refused = _load(
        c,
        _csv(
            "6,Arjun Up,11000,yes,25000,yes,75000,yes,50000,no",
            "7,Riya Up,0,no,25000,yes,60000,yes,40000,yes",
        ),
    )
    assert refused == []
    assert (counts["rows"], counts["loaded"], counts["lines"], counts["payments"], counts["paid"]) == (
        2,
        2,
        6,
        1,
        236000,
    )
    note = "2026-27 fee tracker, paid, sheet row 6"
    assert _paid_lines(c, s["arjun"]) == [
        ("instalment", "1st instalment", 75000, ON, note),
        ("one_time", "One-time fee", 11000, ON, note),
        ("instalment", "Seat token", 25000, ON, note),
    ]
    got = _carried(c, s["family"])
    assert [(g["amount"], g["plan_id"], g["paid_on"], g["reference"], g["note"]) for g in got] == [
        (236000, s["copied"], ON, "Fee tracker AY 26-27", "brought forward from the fee tracker")
    ]
    assert got[0]["receipt_no"] is None
    # owed = carried lines + the red 50,000; paid = what was carried; balance = the red cells only
    assert _year(c, s["family"], s["copied"]) == (Decimal(286000), Decimal(236000), Decimal(50000))


def test_a_second_run_adds_nothing(school):  # noqa: F811
    c, s = school
    text = _csv("6,Arjun Up,11000,yes,25000,yes,0,no,0,no")
    _load(c, text)
    counts, _ = _load(c, text)
    assert (counts["loaded"], counts["lines"], counts["payments"], counts["already"]) == (0, 0, 0, 1)
    assert len(_carried(c, s["family"])) == 1


def test_an_unknown_child_is_refused_by_sheet_row_and_a_row_with_nothing_paid_writes_nothing(school):  # noqa: F811
    c, s = school
    counts, refused = _load(
        c, _csv("6,Nobody Here,11000,yes,0,no,0,no,0,no", "7,Riya Up,0,no,25000,no,0,no,0,no")
    )
    assert refused == [(6, "no child of that name")]
    assert (counts["refused"], counts["nothing_paid"], counts["payments"]) == (1, 1, 0)


def test_a_carried_payment_never_gets_a_receipt_even_with_receipts_switched_on(school):  # noqa: F811
    c, s = school
    c.execute(
        "insert into config (tenant_id, key, value) values (%s, 'fees.receipts', %s)"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (s["tenant"], '{"prefix": "R", "from": "2026-04-01", "first_number": 1}'),
    )
    _load(c, _csv("6,Arjun Up,0,no,25000,yes,0,no,0,no"))
    assert [g["receipt_no"] for g in _carried(c, s["family"])] == [None]


def test_the_route_is_refused_by_the_database_unless_carried_or_a_real_route(school):  # noqa: F811
    c, s = school
    import psycopg

    with pytest.raises(psycopg.errors.CheckViolation):
        with c.transaction():
            c.execute(
                "insert into fee_payment (tenant_id, family_id, amount, paid_on, route, reference, recorded_by)"
                " values (%s, %s, 100, %s, 'gift', 'x', 'a test')",
                (s["tenant"], s["family"], ON),
            )


def test_a_cell_owed_since_7_dec_and_paid_on_the_sheet_is_listed_not_charged_twice(school):  # noqa: F811
    c, s = school
    # 7 Dec: Arjun's one-time fee and Riya's seat token were red (owed)
    rows, _ = carry.read(_owed_csv("6,Arjun Up,11000,0,0,0,11000,0,", "7,Riya Up,0,25000,0,0,25000,0,"))
    carry.carry(c, rows, YEAR, DUE, by="a test")
    counts, listed = _load(
        c,
        _csv(
            "6,Arjun Up,11000,yes,25000,yes,0,no,0,no",
            "7,Riya Up,0,no,25000,yes,60000,yes,0,no",
        ),
    )
    assert sorted(listed) == [
        (6, "OTF paid on the sheet, owed here"),
        (7, "Token paid on the sheet, owed here"),
    ]
    assert (counts["owed_here"], counts["refused"], counts["loaded"], counts["lines"], counts["paid"]) == (
        2,
        0,
        2,
        2,
        85000,
    )
    note = "2026-27 fee tracker, paid, sheet row 7"
    assert _paid_lines(c, s["riya"]) == [("instalment", "1st instalment", 60000, ON, note)]
    assert [g["amount"] for g in _carried(c, s["family"])] == [85000]
    # still owed: the two red lines, untouched
    assert _year(c, s["family"], s["copied"]) == (Decimal(121000), Decimal(85000), Decimal(36000))
