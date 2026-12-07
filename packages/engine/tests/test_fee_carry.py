"""`engine fees carry` (ADR 0158): 2026-27 balances copied from the office's sheet as what is still owed, in a copied plan
that no 2027-28 rule check reads; a doubtful row is loaded with an open fee check; a correction is a reversal plus a new
line (`fee_correct_charge`); a check is settled once. Every person is made up; rolled back."""

import os
from datetime import date
from decimal import Decimal

import psycopg
import pytest

from engine.core import db
from engine.fees import carry, charges
from tests import fee_rows

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

YEAR = "2026-27"
DUE = carry.Due(
    token=date(2026, 4, 15), first=date(2026, 6, 15), second=date(2026, 11, 15), transport=date(2026, 7, 1)
)
HEAD = ",".join(carry.COLUMNS)


def _csv(*rows: str) -> str:
    return "\n".join((HEAD, *rows)) + "\n"


@pytest.fixture
def school(monkeypatch):
    """A school with a copied 2026-27 plan and a 2026-27 school year; Arjun Up (Grade 3) and Riya Up (K2), one family,
    both continuing in 2026-27."""
    with db.connect() as c:
        s = fee_rows.a_fee_school(c, monkeypatch)
        t = s["tenant"]
        s["copied"] = c.execute(
            "insert into fee_plan (tenant_id, year_label, starts_on, ends_on, sibling_percent, pay_in_full_percent,"
            " benefit_cap, late_fee_per_day, referral_amount, switching_months, match_days, rules)"
            " values (%s, %s, '2026-06-01', '2027-05-31', 0, 0, 0, 0, 0, 0, 0, 'copied') returning id",
            (t, YEAR),
        ).fetchone()["id"]
        y26 = c.execute(
            "insert into academic_year (tenant_id, label, starts_on, ends_on) values (%s, %s, '2026-04-01', '2027-03-31')"
            " returning id",
            (t, YEAR),
        ).fetchone()["id"]
        fam = fee_rows.a_family(c, s)
        s["family"] = fam
        s["arjun"] = fee_rows.a_child(c, s, fam, "G3", birthday=date(2018, 5, 1), first="Arjun")
        s["riya"] = fee_rows.a_child(c, s, fam, "K2", birthday=date(2021, 3, 1), first="Riya")
        for kid, grade in ((s["arjun"], "G2"), (s["riya"], "K1")):
            c.execute(
                "insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, intake,"
                " set_by, recorded_by) values (%s, %s, %s, %s, %s, 'continuing', 'rule', 'a test')",
                (t, kid, y26, grade, s["gurukul"]),
            )
        yield c, s
        c.rollback()


def _load(c, text, **kw):
    rows, refused = carry.read(text)
    counts, more = carry.carry(c, rows, YEAR, DUE, by="a test", **kw)
    return counts, refused + more


def _lines(c, child):
    return [
        (x["kind"], x["label"], x["amount"], x["due_on"])
        for x in c.execute(
            "select kind, label, amount, due_on from fee_charge where child_id = %s and plan_id is not null"
            " order by due_on, label",
            (child,),
        ).fetchall()
    ]


def _checks(c, child):
    return c.execute("select reason, settled_at from fee_check where child_id = %s", (child,)).fetchall()


def test_read_takes_commas_and_blanks_and_refuses_a_bad_amount():
    rows, refused = carry.read(
        _csv(
            '6,Arjun   Up,0,,"75,000",50000,125000,22200,',
            "7,Riya Up,0,0,#N/A,0,0,0,",
            "8,,0,0,0,0,0,0,",
            "9,Kabir Up,0,0,1.5,0,0,0,",
        )
    )
    assert [(r.sheet_row, r.student, r.first, r.second, r.transport) for r in rows] == [
        (6, "Arjun Up", Decimal(75000), Decimal(50000), Decimal(22200))
    ]
    assert rows[0].token == 0 and rows[0].check == ""
    assert sorted(refused) == [(7, "bad amount"), (8, "no student"), (9, "bad amount")]


def test_read_names_a_missing_column():
    with pytest.raises(ValueError, match="Transport owed"):
        carry.read(
            "Sheet row,Student,OTF owed,Token owed,1st inst owed,2nd inst owed,School fee owed (Pending),Check with Karthik\n"
        )


def test_unpaid_lines_are_charged_in_the_copied_plan_and_transport_is_a_service(school):
    c, s = school
    counts, refused = _load(c, _csv("6,Arjun Up,11000,25000,75000,50000,161000,22200,"))
    assert refused == []
    assert (counts["rows"], counts["loaded"], counts["lines"], counts["checks"], counts["owed"]) == (
        1,
        1,
        5,
        0,
        183200,
    )
    assert _lines(c, s["arjun"]) == [
        ("one_time", "One-time fee", 11000, date(2026, 4, 15)),
        ("instalment", "Seat token", 25000, date(2026, 4, 15)),
        ("instalment", "1st instalment", 75000, date(2026, 6, 15)),
        ("service", "Transport 2026-27", 22200, date(2026, 7, 1)),
        ("instalment", "2nd instalment", 50000, date(2026, 11, 15)),
    ]
    got = c.execute(
        "select distinct plan_id, note, recorded_by from fee_charge where child_id = %s", (s["arjun"],)
    ).fetchall()
    assert [(g["plan_id"], g["note"], g["recorded_by"]) for g in got] == [
        (s["copied"], "2026-27 fee tracker, sheet row 6", "a test")
    ]
    assert (
        c.execute(
            "select service from fee_charge where child_id = %s and kind = 'service'", (s["arjun"],)
        ).fetchone()["service"]
        == "transport"
    )


def test_a_doubtful_row_is_loaded_with_an_open_check(school):
    c, s = school
    counts, _ = _load(
        c,
        _csv(
            '6,Arjun Up,0,0,75000,50000,125000,0,"red marks say 50,000, Pending says 125,000"',
            "7,Riya Up,0,0,0,30000,40000,0,",
        ),
    )
    assert (counts["loaded"], counts["checks"]) == (2, 2)
    assert [(x["reason"], x["settled_at"]) for x in _checks(c, s["arjun"])] == [
        ("flagged on the sheet (sheet row 6)", None)
    ]
    assert [x["reason"] for x in _checks(c, s["riya"])] == ["lines 30000, Pending 40000 (sheet row 7)"]
    assert len(_lines(c, s["riya"])) == 1


def test_a_row_with_only_a_pending_amount_gets_a_check_and_no_line(school):
    c, s = school
    counts, _ = _load(c, _csv("6,Arjun Up,0,0,0,0,40000,0,", ",,,,,,,,"))
    assert (counts["rows"], counts["loaded"], counts["lines"], counts["checks"], counts["nothing_owed"]) == (
        1,
        1,
        0,
        1,
        0,
    )
    assert [x["reason"] for x in _checks(c, s["arjun"])] == ["lines 0, Pending 40000 (sheet row 6)"]


def test_a_second_run_adds_nothing_and_a_dry_run_writes_nothing(school):
    c, s = school
    text = _csv("6,Arjun Up,0,0,75000,0,75000,0,", "7,Riya Up,0,0,0,0,0,0,")
    dry, _ = _load(c, text, dry_run=True)
    assert (dry["loaded"], dry["lines"], dry["nothing_owed"]) == (1, 1, 1)
    assert _lines(c, s["arjun"]) == []
    _load(c, text)
    again, _ = _load(c, text)
    assert (again["loaded"], again["lines"], again["already"], again["nothing_owed"]) == (0, 0, 1, 1)
    assert len(_lines(c, s["arjun"])) == 1


def test_a_second_run_never_charges_again_what_the_office_reversed(school):
    c, s = school
    text = _csv('6,Arjun Up,11000,0,75000,0,86000,0,"flag"')
    _load(c, text)
    for line in c.execute("select id from fee_charge where child_id = %s", (s["arjun"],)).fetchall():
        c.execute(
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on, reverses, note,"
            " recorded_by) select tenant_id, plan_id, family_id, child_id, 'reversal', 'Reversal: ' || label, -amount,"
            " due_on, id, 'paid in cash', 'karthik' from fee_charge where id = %s",
            (line["id"],),
        )
    c.execute(
        "update fee_check set settled_at = now(), settled_by = 'karthik', settle_note = 'paid' where child_id = %s",
        (s["arjun"],),
    )
    again, _ = _load(c, text)
    assert (again["loaded"], again["lines"], again["checks"], again["already"]) == (0, 0, 0, 1)
    assert (
        c.execute("select owed from fee_account where family_id = %s", (s["family"],)).fetchone()["owed"] == 0
    )


def test_a_name_that_finds_no_child_or_two_is_refused(school):
    c, s = school
    other = fee_rows.a_family(c, s)
    fee_rows.a_child(c, s, other, "G1", first="Riya")
    counts, refused = _load(c, _csv("6,Arjun Upp,0,0,1000,0,1000,0,", "7,Riya Up,0,0,1000,0,1000,0,"))
    assert (counts["loaded"], counts["refused"]) == (0, 2)
    assert sorted(refused) == [(6, "no child of that name"), (7, "2 children of that name")]


def test_the_2027_28_checks_do_not_read_a_copied_plan(school):
    c, s = school
    _load(c, _csv("6,Arjun Up,11000,0,75000,0,86000,0,"))
    t = s["tenant"]
    assert charges.check_one_time(c, t)[1].startswith("PASS one-time-once:")
    assert charges.check_part_year(c, t)[1].startswith("PASS part-year:")
    assert charges.check_cap(c, t)[1].startswith("PASS benefit-cap:")
    assert charges.check_sibling(c, t)[1].startswith("PASS sibling-younger:")


def test_a_copied_year_is_never_raised(school):
    c, _ = school
    with pytest.raises(RuntimeError, match="copied"):
        charges.raise_year(c, YEAR, by="a test")


def test_no_copied_plan_is_refused(school):
    c, _ = school
    with pytest.raises(RuntimeError, match="no copied fee plan 2027-28"):
        carry.carry(c, [], "2027-28", DUE, by="a test")


def test_a_correction_reverses_the_line_and_charges_it_again(school):
    c, s = school
    _load(c, _csv("6,Arjun Up,11000,0,75000,0,86000,0,"))
    first = c.execute(
        "select id from fee_charge where child_id = %s and label = '1st instalment'", (s["arjun"],)
    ).fetchone()["id"]
    new = c.execute(
        "select fee_correct_charge(%s, %s, %s, 50000, 'Karthik: paid 25,000 in October', 'karthik')",
        (s["tenant"], s["family"], first),
    ).fetchone()["fee_correct_charge"]
    rows = c.execute(
        "select kind, amount, reverses, note from fee_charge where child_id = %s and (id = %s or reverses = %s)",
        (s["arjun"], new, first),
    ).fetchall()
    assert sorted((r["kind"], r["amount"]) for r in rows) == [("instalment", 50000), ("reversal", -75000)]
    one_time = c.execute(
        "select id from fee_charge where child_id = %s and kind = 'one_time'", (s["arjun"],)
    ).fetchone()["id"]
    with pytest.raises(psycopg.errors.RaiseException), c.transaction():
        c.execute(
            "select fee_correct_charge(%s, %s, %s, 5000, 'why', 'karthik')",
            (s["tenant"], s["family"], one_time),
        )
    with pytest.raises(psycopg.errors.RaiseException), c.transaction():
        c.execute(
            "select fee_correct_charge(%s, %s, %s, 40000, 'why', 'karthik')",
            (s["tenant"], s["family"], first),
        )


def test_a_check_is_settled_once_with_a_note_and_never_deleted(school):
    c, s = school
    _load(c, _csv('6,Arjun Up,0,0,75000,0,75000,0,"red marks say 0"'))
    check = c.execute("select id from fee_check where child_id = %s", (s["arjun"],)).fetchone()["id"]
    with pytest.raises(psycopg.errors.CheckViolation), c.transaction():
        c.execute("update fee_check set settled_at = now(), settled_by = 'karthik' where id = %s", (check,))
    c.execute(
        "update fee_check set settled_at = now(), settled_by = 'karthik', settle_note = 'amount right' where id = %s",
        (check,),
    )
    with pytest.raises(psycopg.errors.RaiseException), c.transaction():
        c.execute("update fee_check set settle_note = 'changed' where id = %s", (check,))
    with pytest.raises(psycopg.errors.RaiseException), c.transaction():
        c.execute("delete from fee_check where id = %s", (check,))
