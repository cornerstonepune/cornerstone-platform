"""#1346: `engine curriculum stmt-gaps`: the in-scope statements no objective of their level's grades holds, each given
a new objective in its home band (`stmt.gap_home`). A school made for the test, placeholder statements (no framework's
words); rolled back."""

import json
import os
import uuid

import pytest

from engine.core import db
from engine.w1_bank import stmt_gaps as sm

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

FW = "ZZ-GAP"


def _set(c, t, key, value):
    c.execute(
        "insert into config (tenant_id, key, value, description) values (%s, %s, %s, 'a test')"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (t, key, json.dumps(value)),
    )


def _link(c, t, lo, st, relation="meets", source="machine"):
    c.execute(
        "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source)"
        " values (%s, %s, %s, %s, %s, %s)",
        (t, lo, FW, st, relation, source),
    )


def _lo(c, t, code, band, subject="NUM"):
    c.execute(
        "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal)"
        " values (%s, %s, %s, 'Maths', %s, 'Numbers', 'counts objects', 'Procedural')",
        (t, code, band, subject),
    )


@pytest.fixture
def school(monkeypatch):
    """G1 holds Stage 1 and 2, G2 holds Stage 2 and 3; statements 1A (Stage 1), 2A (Stage 2), 3A (Stage 3), 5A
    (Stage 5, no home). Each band has one objective linked to a statement, so no band is bare."""
    with db.connect() as c:
        slug = f"cs-{uuid.uuid4().hex[:8]}"
        t = c.execute("insert into tenant (slug, name) values (%s, 'Gaps') returning id", (slug,)).fetchone()[
            "id"
        ]
        monkeypatch.setenv("TENANT_SLUG", slug)
        _set(
            c,
            t,
            "stmt.scope",
            {
                FW: {
                    "kinds": ["learning_objective"],
                    "levels": ["Stage 1", "Stage 2", "Stage 3", "Stage 5"],
                    "subject": "NUM",
                }
            },
        )
        _set(
            c,
            t,
            "stmt.band_level",
            {"G1": ["Stage 1", "Stage 2"], "G2": ["Stage 2", "Stage 3"], "G3": ["Stage 5"]},
        )
        _set(c, t, "stmt.gap_home", {"Stage 1": "G1", "Stage 2": "G2", "Stage 3": "G2"})
        c.execute(
            "insert into framework (tenant_id, code, name, publisher, kind) values (%s, %s, 'Test', 'test', 'international')",
            (t, FW),
        )
        for code, level in (
            ("1A", "Stage 1"),
            ("2A", "Stage 2"),
            ("3A", "Stage 3"),
            ("5A", "Stage 5"),
            ("0A", "Stage 1"),
        ):
            c.execute(
                "insert into framework_statement (tenant_id, framework_code, code, kind, level_code, text, area)"
                " values (%s, %s, %s, 'learning_objective', %s, 'a placeholder line', 'Number · Counting')",
                (t, FW, code, level),
            )
        c.execute("insert into subject (tenant_id, code, name) values (%s, 'NUM', 'Maths')", (t,))
        for lo, band in (("LO-G1-A", "G1"), ("LO-G2-A", "G2"), ("LO-G3-A", "G3")):
            _lo(c, t, lo, band)
        _link(c, t, "LO-G1-A", "0A")
        _link(c, t, "LO-G2-A", "0A")
        _link(c, t, "LO-G3-A", "0A")
        yield c, t
        c.rollback()


def _codes(c, t):
    return [g.code for g in sm.gaps(c, t, FW)]


def test_a_gap_is_a_statement_no_band_holding_its_level_links_and_a_link_from_a_band_without_the_level_does_not_count(
    school,
):
    c, t = school
    assert _codes(c, t) == ["1A", "2A", "3A", "5A"]
    _link(c, t, "LO-G2-A", "1A")  # G2 does not hold Stage 1
    assert "1A" in _codes(c, t)
    _link(c, t, "LO-G1-A", "1A")
    assert "1A" not in _codes(c, t)
    _link(c, t, "LO-G2-A", "2A", "extends")  # G2 holds Stage 2
    assert "2A" not in _codes(c, t)


def test_a_link_to_an_objective_of_another_subject_or_a_relation_off_the_three_does_not_count(school):
    c, t = school
    c.execute("insert into subject (tenant_id, code, name) values (%s, 'SCI', 'Science')", (t,))
    _lo(c, t, "LO-G1-S", "G1", "SCI")
    _link(c, t, "LO-G1-S", "1A")
    _link(c, t, "LO-G1-A", "2A", "on_step")
    assert {"1A", "2A"} <= set(_codes(c, t))


def test_a_blank_gap_reason_is_no_reason_and_a_written_one_leaves_the_statement_off_the_list(school):
    c, t = school
    _set(c, t, "curriculum.gap.statement.1A", "  ")
    assert "1A" in _codes(c, t)
    _set(c, t, "curriculum.gap.statement.1A", "not taught in Grade 1 at this school")
    assert "1A" not in _codes(c, t)


def test_a_band_with_no_link_to_the_framework_yet_is_named_so_the_run_refuses(school):
    c, t = school
    assert sm.unlinked_bands(c, t, FW) == []
    c.execute("delete from objective_statement where tenant_id = %s and lo_code = 'LO-G3-A'", (t,))
    assert sm.unlinked_bands(c, t, FW) == ["G3"]


def test_the_home_of_a_level_is_the_config_row_and_a_level_without_one_is_listed_and_skipped(school):
    c, t = school
    placed, left = sm.by_home(c, sm.gaps(c, t, FW))
    assert {b: [g.code for g in v] for b, v in placed.items()} == {"G1": ["1A"], "G2": ["2A", "3A"]}
    assert [g.code for g in left] == ["5A"]
    _set(c, t, "stmt.gap_home", {"Stage 1": "G2"})  # G2's list does not hold Stage 1: not a home
    assert sm.homes(c) == {}


def test_apply_makes_an_objective_and_a_link_with_the_right_fields_and_a_second_run_finds_no_gap(school):
    c, t = school
    placed, _ = sm.by_home(c, sm.gaps(c, t, FW))
    run = uuid.uuid4()
    made, undone = sm.fill(c, t, run, placed, "someone@school.invalid")
    assert (made, undone) == (3, [])
    lo = c.execute(
        "select l.code, l.band, l.subject, l.subject_code, l.unit, l.title, l.source, l.source_text, o.relation, o.source as link_source,"
        " o.proposal_id from learning_objective l join objective_statement o on o.tenant_id = l.tenant_id and o.lo_code = l.code"
        " where l.tenant_id = %s and o.statement_code = '1A'",
        (t,),
    ).fetchone()
    assert lo["band"] == "G1" and lo["code"].startswith("LO-G1-N")
    assert (lo["subject"], lo["subject_code"], lo["unit"]) == ("Maths", "NUM", "Counting")
    assert (lo["title"], lo["source"], lo["source_text"]) == ("a placeholder line", "machine", f"{FW} 1A")
    assert (lo["relation"], lo["link_source"], lo["proposal_id"]) == ("meets", "machine", run)
    assert _codes(c, t) == ["5A"], "only the statement with no home is left"
    assert sm.by_home(c, sm.gaps(c, t, FW))[0] == {}, "nothing more to fill"
    two = c.execute(
        "select count(distinct lo_code) as n from objective_statement where tenant_id = %s and proposal_id = %s",
        (t, run),
    ).fetchone()
    assert two["n"] == 3


def test_revert_removes_the_links_and_the_objectives_and_skips_one_a_person_edited(school):
    c, t = school
    placed, _ = sm.by_home(c, sm.gaps(c, t, FW))
    run = uuid.uuid4()
    sm.fill(c, t, run, placed, "someone@school.invalid")
    edited = c.execute(
        "select lo_code from objective_statement where tenant_id = %s and statement_code = '2A' and proposal_id = %s",
        (t, run),
    ).fetchone()["lo_code"]
    c.execute(
        "update learning_objective set source = 'person' where tenant_id = %s and code = %s", (t, edited)
    )
    removed, kept = sm.revert_gaps(c, t, run)
    assert removed == 2 and len(kept) == 1 and kept[0].startswith(edited)
    assert _codes(c, t) == ["1A", "3A", "5A"], "the edited objective keeps its link"
    left = c.execute(
        "select count(*) as n from learning_objective where tenant_id = %s and code like 'LO-%%-N%%'", (t,)
    ).fetchone()
    assert left["n"] == 1


def test_a_run_that_is_not_a_gap_run_cannot_be_reverted(school):
    c, t = school
    with pytest.raises(ValueError):
        sm.revert_gaps(c, t, uuid.uuid4())


# --- #1346 review: cascades, people's edits, undone gaps, the CLI refusal, the one statement set, blank words -------------


def _filled(c, t):
    placed, _ = sm.by_home(c, sm.gaps(c, t, FW))
    run = uuid.uuid4()
    sm.fill(c, t, run, placed, "someone@school.invalid")
    made = c.execute(
        "select lo_code, statement_code from objective_statement where tenant_id = %s and proposal_id = %s",
        (t, run),
    ).fetchall()
    return run, {m["statement_code"]: m["lo_code"] for m in made}


def test_revert_keeps_an_objective_an_activity_holds_and_its_link(school):
    c, t = school
    run, made = _filled(c, t)
    lo = made["1A"]
    c.execute(
        "insert into activity (tenant_id, code, band, strand, name, sheet_no) values (%s, 'ACT-ZZ', 'G1', 'x', 'x', '1')",
        (t,),
    )
    c.execute(
        "insert into activity_objective (tenant_id, activity_code, lo_code, ord) values (%s, 'ACT-ZZ', %s, 1)",
        (t, lo),
    )
    removed, kept = sm.revert_gaps(c, t, run)
    assert removed == 2 and kept == [f"{lo} (something else holds it)"]
    assert (
        c.execute(
            "select count(*) as n from activity_objective where tenant_id = %s and lo_code = %s", (t, lo)
        ).fetchone()["n"]
        == 1
    )
    assert (
        c.execute(
            "select count(*) as n from objective_statement where tenant_id = %s and lo_code = %s and proposal_id = %s",
            (t, lo, run),
        ).fetchone()["n"]
        == 1
    ), "its link survives with it"


def test_revert_keeps_an_objective_a_member_of_staff_changed_even_while_its_source_is_machine(school):
    c, t = school
    run, made = _filled(c, t)
    camp = c.execute("insert into campus (tenant_id, name) values (%s, 'c') returning id", (t,)).fetchone()[
        "id"
    ]
    staff = c.execute(
        "insert into staff (tenant_id, campus_id, active) values (%s, %s, true) returning id", (t, camp)
    ).fetchone()["id"]
    c.execute(
        "insert into change_log (tenant_id, table_name, row_id, op, staff_id) values (%s, 'learning_objective', %s,"
        " 'update', %s)",
        (t, made["3A"], staff),
    )
    removed, kept = sm.revert_gaps(c, t, run)
    assert removed == 2 and kept == [f"{made['3A']} (a person has edited it)"]


def test_a_gap_with_no_subject_or_in_a_band_teaching_none_of_its_subject_is_undone_and_nothing_is_made(
    school,
):
    c, t = school
    g = sm.gaps(c, t, FW)[0]
    no_subject = sm.Gap(FW, "1A", g.level, g.area, "words", None)
    bare_band = sm.Gap(FW, "2A", "Stage 2", g.area, "words", "NUM")
    before = c.execute("select count(*) as n from learning_objective where tenant_id = %s", (t,)).fetchone()[
        "n"
    ]
    made, undone = sm.fill(
        c, t, uuid.uuid4(), {"G1": [no_subject], "G4": [bare_band]}, "someone@school.invalid"
    )
    assert (made, sorted(undone)) == (0, ["1A", "2A"])
    after = c.execute("select count(*) as n from learning_objective where tenant_id = %s", (t,)).fetchone()[
        "n"
    ]
    assert after == before


def test_the_cli_refuses_with_exit_1_and_writes_nothing_while_a_band_has_no_link_to_the_framework(
    school, monkeypatch
):
    from contextlib import contextmanager

    from typer.testing import CliRunner

    from engine import cli
    from engine.w1_bank import cli_stmt_match

    c, t = school
    c.execute("delete from objective_statement where tenant_id = %s and lo_code = 'LO-G3-A'", (t,))

    @contextmanager
    def same(*_a, **_k):
        yield c

    monkeypatch.setattr(cli_stmt_match.db, "connect", same)
    flows = "select count(*) as n from flow_run where tenant_id = %s"
    los = "select count(*) as n from learning_objective where tenant_id = %s"
    before = (c.execute(flows, (t,)).fetchone()["n"], c.execute(los, (t,)).fetchone()["n"])
    out = CliRunner().invoke(
        cli.app, ["curriculum", "stmt-gaps", "--framework", FW, "--apply", "--by", "someone@school.invalid"]
    )
    assert out.exit_code == 1 and "G3 has no link" in out.output
    assert (c.execute(flows, (t,)).fetchone()["n"], c.execute(los, (t,)).fetchone()["n"]) == before


def _a8(c):
    from engine.curriculum import goal

    _, line = goal.run(c, "a8-source-linked")
    return line


def test_a_level_only_a_grade_out_of_scope_maps_to_is_neither_a_gap_nor_a_failure_of_a8(school):
    c, t = school
    _set(c, t, "curriculum.scope", {"subject": "NUM", "grades": ["G1", "G2"]})  # Stage 5 belongs to G3 alone
    assert _codes(c, t) == ["1A", "2A", "3A"]
    assert "4 statements" in _a8(c), "0A, 1A, 2A, 3A: 5A is not counted"


def test_the_gaps_are_exactly_the_statements_a8_counts_unheld(school):
    c, t = school
    _set(c, t, "curriculum.scope", {"subject": "NUM", "grades": ["G1", "G2"]})
    _link(c, t, "LO-G2-A", "2A")
    line = _a8(c)
    assert "4 statements, 2 held, 0 on the gap list" in line
    assert _codes(c, t) == ["1A", "3A"]
    _set(c, t, "curriculum.gap.statement.1A", "not taught here")
    assert "3 held" not in _a8(c) and "1 on the gap list" in _a8(c)
    assert _codes(c, t) == ["3A"]
    _link(c, t, "LO-G3-A", "3A")  # G3 is out of scope: it holds nothing for either count
    assert _codes(c, t) == ["3A"] and "2 held" in _a8(c)


def test_a_statement_with_no_words_is_listed_as_skipped_and_nothing_is_made_for_it(school):
    c, t = school
    c.execute(
        "update framework_statement set text = '  ' where tenant_id = %s and framework_code = %s and code = '1A'",
        (t, FW),
    )
    worded, blank = sm.unworded(sm.gaps(c, t, FW))
    assert [g.code for g in blank] == ["1A"] and "1A" not in [g.code for g in worded]
    assert sm.fill(c, t, uuid.uuid4(), {"G1": blank}, "someone@school.invalid") == (0, ["1A"])
    placed, _ = sm.by_home(c, worded)
    assert sm.fill(c, t, uuid.uuid4(), placed, "someone@school.invalid")[0] == 2
