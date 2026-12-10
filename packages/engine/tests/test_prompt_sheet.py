"""Ticket 05 (#1394): an AI step's prompt is a locked core (git) plus a subject sheet (rows, versioned per subject and
purpose). A prefactor: maths' prompts must be the same bytes after the split as before it, so its evals score the same.

`fixtures/prompts_before_sheets/` holds each in-scope prompt exactly as main composed it at a022624e3, before the split
(skill_spec.prompt_rows for the skills, the prompt file for statement_match). Those files are the source of truth here:
they were written once from the old code and are never regenerated from the new.
"""

import os
from pathlib import Path

import psycopg
import pytest

from engine.core import db, prompt_sheet, settings, skill_spec

BEFORE = Path(__file__).parent / "fixtures" / "prompts_before_sheets"
MATHS = "NUM"
# the Studio's AI steps in scope: 3 write objectives (lo-write's skill), 4 link to framework, 6 lessons and 9 its checker
IN_SCOPE = [
    ("skill.learning-objective", 5),
    ("skill.learning-objective.validate", 5),
    ("statement_match", 2),
    ("skill.lesson", 1),
    ("skill.lesson.validate", 1),
]


def _maths_sheet(purpose: str) -> str:
    want = prompt_sheet.sheet_purpose(purpose)
    got = [s for s in prompt_sheet.seeded() if s["purpose"] == want and s["subject"] == MATHS]
    assert len(got) == 1, f"one maths sheet seeded for {want}"
    return got[0]["text"]


@pytest.mark.parametrize(("purpose", "version"), IN_SCOPE)
def test_the_maths_prompt_is_the_core_plus_the_maths_sheet_byte_for_byte_as_before(purpose, version):
    before = (BEFORE / f"{purpose}.v{version}.txt").read_text()
    assert prompt_sheet.compose(prompt_sheet.core(purpose), _maths_sheet(purpose)) == before


def test_a_core_holds_one_slot_and_a_sheet_holds_none():
    with pytest.raises(prompt_sheet.SheetError):
        prompt_sheet.compose("no slot here", "words")
    with pytest.raises(prompt_sheet.SheetError):
        prompt_sheet.compose("{{sheet}} and {{sheet}}", "words")
    with pytest.raises(prompt_sheet.SheetError):
        prompt_sheet.compose("Rules: {{sheet}}", "a sheet that says {{sheet}}")
    assert prompt_sheet.compose("Rules: {{sheet}}.", "say regroup") == "Rules: say regroup."


def test_the_maths_wording_left_the_cores():
    """What moved is the subject's: no core still holds a line of its maths sheet, and the checker reads its writer's."""
    for purpose, _ in IN_SCOPE:
        sheet = _maths_sheet(purpose)
        assert sheet.splitlines()[0] not in prompt_sheet.core(purpose)
    assert prompt_sheet.sheet_purpose("skill.lesson.validate") == "skill.lesson"
    assert prompt_sheet.sheet_purpose("statement_match") == "statement_match"


needs_db = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs the local copy (bin/testdb)")


def _school(conn):
    return conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]


@needs_db
@pytest.mark.parametrize(("purpose", "version"), IN_SCOPE)
def test_after_a_load_the_maths_prompt_and_the_shared_row_are_the_words_of_before(purpose, version):
    before = (BEFORE / f"{purpose}.v{version}.txt").read_text()
    entry = {p["purpose"]: p for p, _ in skill_spec.prompt_rows(settings.SEED / "skills")}.get(
        purpose
    ) or next(
        p
        for p in settings.seed("prompts.json", "prompts")
        if p["purpose"] == purpose and p["version"] == version
    )
    with db.connect() as conn:
        t = _school(conn)
        settings.load_prompts(conn, t)
        row = conn.execute(
            "select text, active from prompt where tenant_id = %s and purpose = %s and subject is null and version = %s",
            (t, purpose, version),
        ).fetchone()
        assert row["text"] == before
        assert row["active"] is bool(entry.get("active", False)), (
            "which version is active is the seed's, as before"
        )
        assert prompt_sheet.text(conn, t, purpose, MATHS) == before
        conn.rollback()


@needs_db
def test_sheets_are_rows_versioned_per_subject_and_purpose_and_a_second_load_changes_nothing():
    with db.connect() as conn:
        t = _school(conn)
        settings.load_prompts(conn, t)
        count = (
            "select purpose, subject, version, active from prompt_sheet where tenant_id = %s order by 1, 2, 3"
        )
        first = conn.execute(count, (t,)).fetchall()
        assert {(r["purpose"], r["subject"], r["version"], r["active"]) for r in first} >= {
            ("skill.lesson", MATHS, 1, True),
            ("skill.learning-objective", MATHS, 1, True),
            ("statement_match", MATHS, 1, True),
        }
        settings.load_prompts(conn, t)
        assert conn.execute(count, (t,)).fetchall() == first
        conn.rollback()


@needs_db
def test_a_second_subject_is_only_rows_its_sheet_makes_its_prompt_with_the_same_core():
    """A subject with nothing but a subject row and a sheet row composes its own prompt; no code names it."""
    words = "1. **One objective.** Read a short poem aloud with the class, then ask what the child noticed."
    with db.connect() as conn:
        t = _school(conn)
        settings.load_prompts(conn, t)
        conn.execute("insert into subject (tenant_id, code, name) values (%s, 'TST', 'A test subject')", (t,))
        conn.execute(
            "insert into prompt_sheet (tenant_id, purpose, subject, version, text, active)"
            " values (%s, 'skill.lesson', 'TST', 1, %s, true)",
            (t, words),
        )
        maths, other = (
            prompt_sheet.text(conn, t, "skill.lesson", MATHS),
            prompt_sheet.text(conn, t, "skill.lesson", "TST"),
        )
        checker = prompt_sheet.text(conn, t, "skill.lesson.validate", "TST")
        assert other != maths and words in other and words in checker
        assert _maths_sheet("skill.lesson") not in other
        core = prompt_sheet.core("skill.lesson")
        head, tail = core.split(prompt_sheet.SLOT)
        assert other.startswith(head) and other.endswith(tail) and maths.startswith(head)
        with pytest.raises(prompt_sheet.SheetError):
            prompt_sheet.text(
                conn, t, "statement_match", "TST"
            )  # no sheet of its own for that step: refused, never guessed
        conn.rollback()


@needs_db
def test_a_sheet_version_keeps_its_words_and_only_its_active_flag_moves():
    with db.connect() as conn:
        t = _school(conn)
        settings.load_prompts(conn, t)
        key = (t, "skill.lesson", MATHS, 1)
        where = " where tenant_id = %s and purpose = %s and subject = %s and version = %s"
        conn.execute("savepoint s")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("update prompt_sheet set text = 'other words'" + where, key)
        conn.execute("rollback to savepoint s")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("delete from prompt_sheet" + where, key)
        conn.execute("rollback to savepoint s")
        conn.execute("update prompt_sheet set active = false" + where, key)
        assert conn.execute("select active from prompt_sheet" + where, key).fetchone()["active"] is False
        conn.rollback()
