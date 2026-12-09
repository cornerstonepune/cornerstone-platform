"""#1320, ADR 0195 goal 22: `engine curriculum goal a8-source-linked`. Every in-scope maths objective holds a statement of
its grade's level of the subject's framework (`stmt.scope`, `stmt.band_level`), or has a reason; every such statement is
held, or is on the gap list. A school made for the test, placeholder statements (no framework's words); rolled back."""

import json
import os
import uuid

import pytest

from engine.core import db
from engine.curriculum import goal

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

FW = "ZZ-SRC"


def _set(c, t, key, value):
    c.execute(
        "insert into config (tenant_id, key, value, description) values (%s, %s, %s, 'a test')"
        " on conflict (tenant_id, key) do update set value = excluded.value",
        (t, key, json.dumps(value)),
    )


def _link(c, t, lo, st, relation="meets"):
    c.execute(
        "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation)"
        " values (%s, %s, %s, %s, %s)",
        (t, lo, FW, st, relation),
    )


@pytest.fixture
def empty(monkeypatch):
    with db.connect() as c:
        slug = f"cs-{uuid.uuid4().hex[:8]}"
        t = c.execute(
            "insert into tenant (slug, name) values (%s, 'Empty') returning id", (slug,)
        ).fetchone()["id"]
        monkeypatch.setenv("TENANT_SLUG", slug)
        yield {"c": c, "t": t}
        c.rollback()


@pytest.fixture
def school(empty):
    """Two Grade 1 maths objectives; two statements of Stage 1 (the grade's level) and one of Stage 2 (out of scope)."""
    c, t = empty["c"], empty["t"]
    _set(c, t, "curriculum.scope", {"subject": "NUM", "grades": ["G1"]})
    _set(
        c,
        t,
        "stmt.scope",
        {FW: {"kinds": ["learning_objective"], "levels": ["Stage 1", "Stage 2"], "subject": "NUM"}},
    )
    _set(c, t, "stmt.band_level", {"G1": ["Stage 1"], "G2": ["Stage 2"]})
    c.execute(
        "insert into framework (tenant_id, code, name, publisher, kind) values (%s, %s, 'A test framework', 'test',"
        " 'international')",
        (t, FW),
    )
    for code, level in (("1X.01", "Stage 1"), ("1X.02", "Stage 1"), ("2X.01", "Stage 2")):
        c.execute(
            "insert into framework_statement (tenant_id, framework_code, code, kind, level_code, text)"
            " values (%s, %s, %s, 'learning_objective', %s, 'a placeholder line')",
            (t, FW, code, level),
        )
    c.execute(
        "insert into subject (tenant_id, code, name) select %s, code, name from subject where code = 'NUM' limit 1",
        (t,),
    )
    for code in ("LO-G1-A", "LO-G1-B"):
        c.execute(
            "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal)"
            " values (%s, %s, 'G1', 'Maths', 'NUM', 'Numbers', 'counts objects', 'Procedural')",
            (t, code),
        )
    return empty


def test_a8_fails_on_an_empty_school(empty):
    ok, line = goal.run(empty["c"], "a8-source-linked")
    assert not ok and line.startswith("FAIL a8-source-linked")


def test_a8_passes_when_every_objective_and_every_statement_of_the_grades_level_is_held(school):
    c, t = school["c"], school["t"]
    _link(c, t, "LO-G1-A", "1X.01")
    _link(c, t, "LO-G1-B", "1X.02", "partly_meets")
    ok, line = goal.run(c, "a8-source-linked")
    assert ok, line
    assert "2X.01" not in line, "counts only, and the Stage 2 statement is out of a G1 scope"


def test_a8_fails_while_a_statement_of_the_grades_level_is_held_by_nobody_and_passes_once_it_is_on_the_gap_list(
    school,
):
    c, t = school["c"], school["t"]
    _link(c, t, "LO-G1-A", "1X.01")
    _link(c, t, "LO-G1-B", "1X.01")
    ok, _ = goal.run(c, "a8-source-linked")
    assert not ok, "1X.02 is held by no objective"
    _set(c, t, "curriculum.gap.statement.1X.02", "not taught in Grade 1 at this school")
    ok, line = goal.run(c, "a8-source-linked")
    assert ok, line


def test_a8_fails_while_an_objective_holds_no_statement_and_passes_once_it_has_a_reason(school):
    c, t = school["c"], school["t"]
    _link(c, t, "LO-G1-A", "1X.01")
    _link(c, t, "LO-G1-A", "1X.02")
    ok, _ = goal.run(c, "a8-source-linked")
    assert not ok, "LO-G1-B holds nothing"
    _set(c, t, "curriculum.no_statement.LO-G1-B", "the school's own objective: Indian number names")
    ok, line = goal.run(c, "a8-source-linked")
    assert ok, line


def test_a8_counts_only_the_three_relations(school):
    c, t = school["c"], school["t"]
    _link(c, t, "LO-G1-A", "1X.01", "evidence_for")
    _link(c, t, "LO-G1-B", "1X.02")
    ok, _ = goal.run(c, "a8-source-linked")
    assert not ok, "evidence_for is not meets, partly_meets or extends"


def test_a8_fails_when_objectives_hold_only_another_grades_statements(school):
    c, t = school["c"], school["t"]
    _set(c, t, "curriculum.scope", {"subject": "NUM", "grades": ["G1", "G2"]})
    c.execute(
        "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal)"
        " values (%s, 'LO-G2-A', 'G2', 'Maths', 'NUM', 'Numbers', 'counts objects', 'Procedural')",
        (t,),
    )
    _link(c, t, "LO-G1-A", "2X.01")
    _link(c, t, "LO-G1-B", "2X.01")
    _link(c, t, "LO-G2-A", "1X.01")
    _link(c, t, "LO-G2-A", "1X.02")
    ok, line = goal.run(c, "a8-source-linked")
    assert not ok, line
    assert "0 linked" in line and "0 held" in line


def test_a8_ignores_a_reason_with_a_blank_value(school):
    c, t = school["c"], school["t"]
    _link(c, t, "LO-G1-A", "1X.01")
    _link(c, t, "LO-G1-A", "1X.02")
    _set(c, t, "curriculum.no_statement.LO-G1-B", "  ")
    ok, _ = goal.run(c, "a8-source-linked")
    assert not ok, "a blank reason is no reason"
    _set(c, t, "curriculum.no_statement.LO-G1-B", "Indian number names")
    ok, line = goal.run(c, "a8-source-linked")
    assert ok, line
    _link(c, t, "LO-G1-B", "1X.01")
    _set(c, t, "curriculum.gap.statement.1X.02", "")
    ok, _ = goal.run(c, "a8-source-linked")
    assert ok, "1X.02 is held by LO-G1-A"


# --- #1341: a grade is held against two stages (its age's and the one either side) -----------------------------------


@pytest.fixture
def two_stages(school):
    """G1 -> Stage 1 and 2, G2 -> Stage 2 and 3; scope G1 and G2; one G2 objective and one Stage 3 statement more."""
    c, t = school["c"], school["t"]
    _set(c, t, "curriculum.scope", {"subject": "NUM", "grades": ["G1", "G2"]})
    _set(
        c,
        t,
        "stmt.band_level",
        {"G1": ["Stage 1", "Stage 2"], "G2": ["Stage 2", "Stage 3"], "G3": ["Stage 3", "Stage 4"]},
    )
    _set(
        c,
        t,
        "stmt.scope",
        {
            FW: {
                "kinds": ["learning_objective"],
                "levels": ["Stage 1", "Stage 2", "Stage 3", "Stage 4"],
                "subject": "NUM",
            }
        },
    )
    for code, level in (("3X.01", "Stage 3"), ("4X.01", "Stage 4")):
        c.execute(
            "insert into framework_statement (tenant_id, framework_code, code, kind, level_code, text)"
            " values (%s, %s, %s, 'learning_objective', %s, 'a placeholder line')",
            (t, FW, code, level),
        )
    c.execute(
        "insert into learning_objective (tenant_id, code, band, subject, subject_code, unit, title, signal)"
        " values (%s, 'LO-G2-A', 'G2', 'Maths', 'NUM', 'Numbers', 'counts to 1000', 'Procedural')",
        (t,),
    )
    return school


def test_a8_a_g2_objective_linked_by_a_stage_3_statement_is_linked(two_stages):
    c, t = two_stages["c"], two_stages["t"]
    _link(c, t, "LO-G1-A", "1X.01")
    _link(c, t, "LO-G1-A", "1X.02")
    _link(c, t, "LO-G1-B", "2X.01")
    _link(c, t, "LO-G2-A", "3X.01", "partly_meets")
    ok, line = goal.run(c, "a8-source-linked")
    assert ok, line
    assert "3 objectives, 3 linked" in line
    assert "4 statements, 4 held" in line, "Stage 1, 2 and 3 are some in-scope grade's levels; Stage 4 is not"


def test_a8_a_stage_2_statement_held_only_by_a_g1_objective_is_held(two_stages):
    c, t = two_stages["c"], two_stages["t"]
    _link(c, t, "LO-G1-A", "1X.01")
    _link(c, t, "LO-G1-A", "1X.02")
    _link(c, t, "LO-G1-B", "2X.01")
    _link(c, t, "LO-G2-A", "3X.01")
    ok, line = goal.run(c, "a8-source-linked")
    assert ok, "2X.01 is Stage 2, in G1's list: G1's link holds it for G2 too"


def test_a8_a_g1_objective_linked_only_by_a_stage_4_statement_still_fails(two_stages):
    c, t = two_stages["c"], two_stages["t"]
    _link(c, t, "LO-G1-A", "1X.01")
    _link(c, t, "LO-G1-A", "1X.02")
    _link(c, t, "LO-G1-B", "4X.01")
    _link(c, t, "LO-G2-A", "2X.01")
    _link(c, t, "LO-G2-A", "3X.01")
    ok, line = goal.run(c, "a8-source-linked")
    assert not ok, line
    assert "2 linked" in line, "LO-G1-B holds only Stage 4, outside G1's Stage 1 and 2"
