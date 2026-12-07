"""Hidden twin of tests/test_fee_carry.py (ADR 0158): money, privacy and the database's own refusals."""

import os
from datetime import date

import psycopg
import pytest
from typer.testing import CliRunner

from engine.fees import carry, cli, ledger, plan
from tests import fee_rows
from tests import test_fee_carry as visible

DUE, YEAR, _csv, _load = visible.DUE, visible.YEAR, visible._csv, visible._load
school = visible.school  # the visible tests' fixture

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


def test_the_command_prints_counts_and_sheet_rows_never_a_name(school, tmp_path, monkeypatch):
    c, _ = school
    monkeypatch.setattr(cli.db, "connect", lambda *a, **k: _Same(c))
    f = tmp_path / "dues.csv"
    f.write_text(
        _csv("6,Arjun Up,0,0,75000,0,75000,0,", "7,Zorawar Nobody,0,0,1000,0,1000,0,"), encoding="utf-8"
    )
    out = CliRunner().invoke(
        cli.fees_app,
        [
            "carry",
            str(f),
            "--token-due",
            "2026-04-15",
            "--first-due",
            "2026-06-15",
            "--second-due",
            "2026-11-15",
            "--transport-due",
            "2026-07-01",
        ],
    )
    assert out.exit_code == 0, out.output
    assert "Arjun" not in out.output and "Zorawar" not in out.output and " Up" not in out.output
    assert "sheet row 7: no child of that name" in out.output
    assert "dry run" in out.output


class _Same:
    def __init__(self, c):
        self.c = c

    def __enter__(self):
        return self.c

    def __exit__(self, *a):
        return False


def test_a_dry_run_leaves_no_access_log_and_a_load_logs_reads_as_the_runner(school):
    c, s = school
    before = c.execute("select count(*) as n from access_log where actor = 'a test'").fetchone()["n"]
    _load(c, _csv("6,Arjun Up,0,0,75000,0,75000,0,"), dry_run=True)
    assert c.execute("select count(*) as n from access_log where actor = 'a test'").fetchone()["n"] == before
    _load(c, _csv("6,Arjun Up,0,0,75000,0,75000,0,"))
    assert (
        c.execute(
            "select count(*) as n from access_log where actor = 'a test' and child_id = %s", (s["arjun"],)
        ).fetchone()["n"]
        >= 1
    )


def test_another_schools_copied_plan_is_never_used(school, monkeypatch):
    c, s = school
    other = fee_rows.a_fee_school(c, monkeypatch)  # now the engine works for a school with no copied plan
    assert other["tenant"] != s["tenant"]
    with pytest.raises(RuntimeError, match="no copied fee plan 2026-27"):
        carry.carry(c, [], YEAR, DUE, by="a test")


def test_a_child_of_another_school_with_the_same_name_is_not_found(school, monkeypatch):
    c, s = school
    mine = s["tenant"]
    other = fee_rows.a_fee_school(c, monkeypatch)
    fee_rows.a_child(c, other, fee_rows.a_family(c, other), "G1", first="Arjun")
    monkeypatch.setenv(
        "TENANT_SLUG", c.execute("select slug from tenant where id = %s", (mine,)).fetchone()["slug"]
    )
    counts, refused = _load(c, _csv("6,Arjun Up,0,0,75000,0,75000,0,"))
    assert (counts["loaded"], refused) == (1, [])


def test_a_second_run_opens_no_second_check(school):
    c, s = school
    text = _csv('6,Arjun Up,0,0,75000,0,75000,0,"red marks say 0"')
    _load(c, text)
    _load(c, text)
    assert (
        c.execute("select count(*) as n from fee_check where child_id = %s", (s["arjun"],)).fetchone()["n"]
        == 1
    )


def test_the_plan_checks_still_pass_with_a_copied_plan_loaded(school):
    c, s = school
    _load(c, _csv("6,Arjun Up,11000,25000,75000,50000,161000,22200,"))
    t = s["tenant"]
    assert ledger.check_pay_in_full(c, t)[1].startswith("PASS pay-in-full:")
    assert plan.check_examples(c, t)[1].startswith("PASS worked-examples:")


def test_a_correction_is_refused_across_families_without_a_note_or_at_nothing(school):
    c, s = school
    _load(c, _csv("6,Arjun Up,0,0,75000,0,75000,22200,"))
    first = c.execute(
        "select id from fee_charge where child_id = %s and label = '1st instalment'", (s["arjun"],)
    ).fetchone()["id"]
    stranger = fee_rows.a_family(c, s)
    for family, amount, note in (
        (stranger, 50000, "why"),
        (s["family"], 0, "why"),
        (s["family"], 50000, " "),
    ):
        with pytest.raises(psycopg.errors.RaiseException), c.transaction():
            c.execute(
                "select fee_correct_charge(%s, %s, %s, %s, %s, 'karthik')",
                (s["tenant"], family, first, amount, note),
            )
    bus = c.execute(
        "select id from fee_charge where child_id = %s and kind = 'service'", (s["arjun"],)
    ).fetchone()["id"]
    new = c.execute(
        "select fee_correct_charge(%s, %s, %s, 11100, 'one term only', 'karthik') as id",
        (s["tenant"], s["family"], bus),
    ).fetchone()["id"]
    got = c.execute(
        "select kind, service, label, due_on, amount from fee_charge where id = %s", (new,)
    ).fetchone()
    assert (got["kind"], got["service"], got["label"], got["due_on"], got["amount"]) == (
        "service",
        "transport",
        "Transport 2026-27",
        date(2026, 7, 1),
        11100,
    )
    owed = c.execute("select owed from fee_account where family_id = %s", (s["family"],)).fetchone()["owed"]
    assert owed == 75000 + 11100


def test_a_service_line_needs_a_child_and_a_positive_amount(school):
    c, s = school
    for child, amount in ((None, 1000), (s["arjun"], -1000)):
        with pytest.raises(psycopg.errors.CheckViolation), c.transaction():
            c.execute(
                "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, service, label, amount, due_on,"
                " recorded_by) values (%s, %s, %s, %s, 'service', 'transport', 'Bus', %s, '2026-07-01', 'a test')",
                (s["tenant"], s["copied"], s["family"], child, amount),
            )


def test_the_sheets_own_note_never_reaches_the_database(school):
    c, s = school
    _load(c, _csv('6,Arjun Up,0,0,75000,0,75000,0,"ask Meera Up, mother of Arjun"'))
    reasons = [
        r["reason"] for r in c.execute("select reason from fee_check where child_id = %s", (s["arjun"],))
    ]
    assert reasons == ["flagged on the sheet (sheet row 6)"]


def test_a_correction_runs_as_the_engine_and_a_second_one_of_the_same_line_is_refused(school):
    c, s = school
    _load(c, _csv("6,Arjun Up,0,0,75000,0,75000,0,"))
    first = c.execute(
        "select id from fee_charge where child_id = %s and label = '1st instalment'", (s["arjun"],)
    ).fetchone()["id"]
    with c.transaction():
        c.execute("set local role app_engine")
        c.execute(
            "select fee_correct_charge(%s, %s, %s, 50000, 'why', 'karthik')",
            (s["tenant"], s["family"], first),
        )
        c.execute("reset role")
    with pytest.raises(psycopg.errors.RaiseException), c.transaction():
        c.execute(
            "select fee_correct_charge(%s, %s, %s, 40000, 'why', 'karthik')",
            (s["tenant"], s["family"], first),
        )


def test_bad_sheet_rows_and_other_scripts_digits_are_refused_not_fatal():
    rows, refused = carry.read(_csv("x,Arjun Up,0,0,0,0,0,0,", "6,Arjun Up,0,0,\u00b2,0,0,0,"))
    assert rows == [] and sorted(refused) == [(0, "bad sheet row"), (6, "bad amount")]
