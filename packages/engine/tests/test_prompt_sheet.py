"""Ticket 05 (#1394): an AI step's prompt is a locked core (git) plus a subject sheet (rows, versioned per subject and
purpose). A prefactor: maths' prompts must be the same bytes after the split as before it, so its evals score the same.

`fixtures/prompts_before_sheets/` holds each in-scope prompt exactly as main composed it at a022624e3, before the split
(skill_spec.prompt_rows for the skills, the prompt file for statement_match), and `fixtures/prompt_rows_before_sheets.json`
every prompt row `settings.load_prompts` wrote at that commit (purpose, version, subject, model, active, effort, and the
sha256 of its json_schema and text). Both were captured once by running a022624e3's own code, before any change, and are
never regenerated from the new code.
"""

import hashlib
import json
import logging
import os
from pathlib import Path

import psycopg
import pytest

from engine.core import db, prompt_sheet, settings, skill_spec

FIXTURES = Path(__file__).parent / "fixtures"
BEFORE = FIXTURES / "prompts_before_sheets"
ROWS_BEFORE = json.loads((FIXTURES / "prompt_rows_before_sheets.json").read_text())["rows"]
MATHS = "NUM"
# the Studio's AI steps in scope: 3 write objectives (lo-write's skill), 4 link to framework, 6 lessons and 9 its checker,
# 8 link question kinds to objectives
IN_SCOPE = [
    ("skill.learning-objective", 5),
    ("skill.learning-objective.validate", 5),
    ("statement_match", 2),
    ("skill.lesson", 1),
    ("skill.lesson.validate", 1),
    ("skill.question-objective", 2),
    ("skill.question-objective.validate", 2),
]


def _maths_sheet(purpose: str) -> str:
    want = prompt_sheet.sheet_purpose(purpose)
    pinned = {
        pin.version for p, (_, pin) in prompt_sheet.cores().items() if prompt_sheet.sheet_purpose(p) == want
    }
    got = [
        s
        for s in prompt_sheet.seeded()
        if s["purpose"] == want and s["subject"] == MATHS and s["version"] in pinned
    ]
    assert len(got) == 1, f"one pinned maths sheet seeded for {want}"
    return got[0]["text"]


def _row(p: dict, text: str) -> dict:
    return {
        "purpose": p["purpose"],
        "version": p["version"],
        "subject": p.get("subject"),
        "model": p["model"],
        "active": p.get("active", False),
        "effort": p.get("effort"),
        "json_schema_sha256": hashlib.sha256(
            json.dumps(p["json_schema"], sort_keys=True).encode()
        ).hexdigest(),
        "text_sha256": hashlib.sha256(text.encode()).hexdigest(),
    }


class _Recorder:
    """A connection that keeps every prompt row `put_prompt` writes and answers nothing else."""

    def __init__(self) -> None:
        self.rows: list[dict] = []

    def execute(self, q: str, params=None):
        if q.startswith("insert into prompt "):
            _, purpose, version, text, model, schema, active, subject, effort = params
            p = {"purpose": purpose, "version": version, "model": model, "json_schema": json.loads(schema)}
            self.rows.append(_row({**p, "active": active, "subject": subject, "effort": effort}, text))
        return self

    def fetchone(self):
        return None

    def fetchall(self):
        return []


def _key(r: dict) -> tuple:
    return (r["purpose"], r["version"], r["subject"] or "")


def _as_before(rows: list[dict]) -> list[dict]:
    """The rows that existed before the split, sorted: a prompt seeded since (notice_draft, playbook_draft, a new version)
    is not the split's to keep, and the comparison is that every row there was is written exactly as it was. `active`
    is left out: switching a prompt on after its score is the owner's call (skill.learning-objective v5, 17 Dec), not
    the split's."""
    before = {_key(r) for r in ROWS_BEFORE}
    return sorted(
        ({k: v for k, v in r.items() if k != "active"} for r in rows if _key(r) in before), key=_key
    )


@pytest.mark.parametrize(("purpose", "version"), IN_SCOPE)
def test_the_maths_prompt_is_the_core_plus_the_maths_sheet_byte_for_byte_as_before(purpose, version):
    before = (BEFORE / f"{purpose}.v{version}.txt").read_text()
    assert prompt_sheet.compose(prompt_sheet.core(purpose), _maths_sheet(purpose)) == before


def test_every_prompt_row_the_load_writes_is_the_row_main_wrote_before_the_split():
    """All of them, not only those in scope: purpose, version, subject, model, active, effort, schema and text."""
    conn = _Recorder()
    settings.load_prompts(conn, "school")  # type: ignore[arg-type]
    assert _as_before(conn.rows) == _as_before(ROWS_BEFORE)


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
    assert prompt_sheet.sheet_purpose("statement_match.validate") == "statement_match.validate", (
        "only a skill's checker reads its writer's sheet"
    )


def test_one_pin_a_subject_and_purpose_and_it_is_a_seeded_sheet():
    """The cores of one purpose (a writer and its checker) pin one sheet version per subject, and that version is seeded:
    the pin is the one place that says which version the shared rows are made from."""
    seeded = {(s["purpose"], s["subject"], s["version"]) for s in prompt_sheet.seeded()}
    pins: dict[tuple[str, str], set[int]] = {}
    for purpose, (_, pin) in prompt_sheet.cores().items():
        key = (prompt_sheet.sheet_purpose(purpose), pin.subject)
        pins.setdefault(key, set()).add(pin.version)
        assert (*key, pin.version) in seeded, f"{purpose} pins a sheet that is not seeded"
    assert all(len(v) == 1 for v in pins.values()), pins


needs_db = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs the local copy (bin/testdb)")


def _school(conn):
    return conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]


def _load(conn, t):
    settings.load_prompts(conn, t)
    return prompt_sheet.load(conn, t)


def _db_rows(conn, t) -> list[dict]:
    got = conn.execute(
        "select purpose, version, subject, model, active, effort, json_schema, text from prompt where tenant_id = %s",
        (t,),
    ).fetchall()
    return [_row(r, r["text"]) for r in got]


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
        _load(conn, t)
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
def test_the_pinned_sheet_is_the_active_one_after_a_load():
    """The shared rows are made from the pinned version; the subject's active sheet is that same version, so the two
    cannot say different things. Moving `active` past the pin is ticket 06's, with the pin moved in the same change."""
    with db.connect() as conn:
        t = _school(conn)
        _load(conn, t)
        for purpose, (_, pin) in prompt_sheet.cores().items():
            assert prompt_sheet.sheet(conn, t, purpose, pin.subject)["version"] == pin.version, purpose
        conn.rollback()


@needs_db
def test_sheets_are_rows_versioned_per_subject_and_purpose_and_a_second_load_changes_nothing():
    with db.connect() as conn:
        t = _school(conn)
        _load(conn, t)
        count = (
            "select purpose, subject, version, active from prompt_sheet where tenant_id = %s order by 1, 2, 3"
        )
        first = conn.execute(count, (t,)).fetchall()
        assert {(r["purpose"], r["subject"], r["version"], r["active"]) for r in first} >= {
            ("skill.lesson", MATHS, 1, True),
            ("skill.learning-objective", MATHS, 1, True),
            ("skill.question-objective", MATHS, 1, True),
            ("statement_match", MATHS, 1, True),
        }
        _load(conn, t)
        assert conn.execute(count, (t,)).fetchall() == first
        conn.rollback()


@needs_db
def test_a_school_without_the_subject_loads_its_prompts_as_before_and_skips_the_sheets(caplog):
    """`engine load --settings` never fails whole because of a sheet: a school with no maths subject row gets every
    prompt row as before, no sheet row, and the load says which sheets it skipped (maths' among them; any subject
    the school lacks, #1398)."""
    with db.connect() as conn:
        t = conn.execute(
            "insert into tenant (slug, name) values ('t05-no-subjects', 'T05') returning id"
        ).fetchone()["id"]
        with caplog.at_level(logging.WARNING, logger=prompt_sheet.__name__):
            skipped = _load(conn, t)
        assert _as_before(_db_rows(conn, t)) == _as_before(ROWS_BEFORE)
        assert (
            conn.execute("select count(*) as n from prompt_sheet where tenant_id = %s", (t,)).fetchone()["n"]
            == 0
        )
        assert skipped and all("no subject" in s for s in skipped) and any(MATHS in s for s in skipped)
        assert "skill.lesson" in caplog.text and "no subject" in caplog.text
        conn.rollback()


@needs_db
def test_a_seeded_sheet_whose_words_differ_from_its_row_is_skipped_not_fatal(caplog):
    """A sheet file edited in place (its words differ from the stored version) is reported and left as stored; the rest
    of the load goes on."""
    with db.connect() as conn:
        t = conn.execute(
            "insert into tenant (slug, name) values ('t05-edited', 'T05') returning id"
        ).fetchone()["id"]
        conn.execute("insert into subject (tenant_id, code, name) values (%s, %s, 'Maths')", (t, MATHS))
        conn.execute(
            "insert into prompt_sheet (tenant_id, purpose, subject, version, text, active)"
            " values (%s, 'skill.lesson', %s, 1, 'the words stored first', true)",
            (t, MATHS),
        )
        with caplog.at_level(logging.WARNING, logger=prompt_sheet.__name__):
            skipped = _load(conn, t)
        assert [s for s in skipped if "skill.lesson" in s and "differs" in s]
        assert prompt_sheet.sheet(conn, t, "skill.lesson", MATHS)["text"] == "the words stored first"
        assert prompt_sheet.sheet(conn, t, "skill.learning-objective", MATHS)["version"] == 1
        conn.rollback()


@needs_db
def test_a_second_subject_is_only_rows_its_sheet_makes_its_prompt_with_the_same_core():
    """A subject with nothing but a subject row and a sheet row composes its own prompt; no code names it."""
    words = "1. **One objective.** Read a short poem aloud with the class, then ask what the child noticed."
    with db.connect() as conn:
        t = _school(conn)
        _load(conn, t)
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
        _load(conn, t)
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
