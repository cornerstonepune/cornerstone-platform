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
