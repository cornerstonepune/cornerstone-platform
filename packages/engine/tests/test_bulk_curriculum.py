"""Curriculum objectives and activities from a spreadsheet (ADR 0220, w1_bank/bulk_curriculum.py and bulk_activities.py):
only a coordinator uploads; a new row gets an upload code no loader uses and reads as a person's; a row that names a code
fills only the empty fields of what is there. Rolled back; every row here is made up (placeholder titles, no names)."""

import os
import uuid
from collections.abc import Mapping
from typing import Any

import pytest
from psycopg import sql

from engine.core import bulk, db
from engine.w1_bank import bulk_activities, bulk_curriculum
from engine.w1_bank.seed_activity import by_a_person
from tests.voice_rows import a_k2_class

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")


@pytest.fixture
def world():
    with db.connect() as c:
        t = db.one(c, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
        campus = db.one(c, "select id from campus where tenant_id = %s limit 1", (t,))["id"]
        k = a_k2_class(c)
        boss = db.one(
            c, "insert into staff (tenant_id, campus_id) values (%s, %s) returning id", (t, campus)
        )["id"]
        c.execute("insert into pii.staff (tenant_id, staff_id, name, email) values (%s, %s, 'Placeholder', %s)",
                  (t, boss, f"coordinator-{uuid.uuid4().hex[:8]}@example.org"))  # fmt: skip
        c.execute(
            "insert into staff_role_grant (tenant_id, staff_id, role_code, valid_from, granted_by)"
            " values (%s, %s, 'coordinator', '2026-01-01', 'test')",
            (t, boss),
        )
        sub = db.one(
            c,
            "select code, coalesce(label, name) as word from subject where tenant_id = %s and code = 'ENG'",
            (t,),
        )
        tag = uuid.uuid4().hex[:6].upper()
        lo, act = f"LO-G2-T{tag}", f"ACT-G2-T{tag}"
        c.execute(
            "insert into learning_objective (tenant_id, code, band, subject, unit, title, signal, source, subject_code)"
            " values (%s, %s, 'G2', %s, '', 'Reads a short made-up poem aloud', 'Foundational', 'machine', 'ENG')",
            (t, lo, sub["word"]),
        )
        c.execute(
            "insert into activity (tenant_id, code, band, strand, name, steps, level_0)"
            " values (%s, %s, 'G2', 'Reading', 'Poem walk', 'Old steps', '')",
            (t, act),
        )
        yield {
            "c": c,
            "t": t,
            "boss": boss,
            "educator": k["staff"],
            "lo": lo,
            "act": act,
            "word": sub["word"],
            "tag": tag,
        }
        c.rollback()


def _file(base: dict[str, str], *cells: dict[str, str], **choices: dict) -> list[Mapping[str, Any]]:
    return [
        {"row": n, "cells": base | c, "choice": choices.get(f"r{n}", {})}
        for n, c in enumerate(cells, start=2)
    ]


OBJ = {"grade": "G2", "subject": "English", "unit": "Made-up unit", "title": "", "code": "", "signal": ""}
ACT = {"grade": "G2", "subject": "ENG", "strand": "Reading", "name": "", "code": "", "objectives": "",
       "steps": "", "materials": "", "level_0": "", "level_1": "", "level_2": "", "level_3": ""}  # fmt: skip


def _row(w, table: str, code: str) -> dict:
    q = sql.SQL("select * from {} where tenant_id = %s and code = %s").format(sql.Identifier(table))
    return w["c"].execute(q, (w["t"], code)).fetchone()


def test_a_new_objective_gets_an_upload_code_and_reads_as_a_persons(world):
    w = world
    title = f"Names three made-up things in a picture {w['tag']}"
    sent = _file(
        OBJ, {"title": title, "signal": "conceptual"}, {"title": title + " again", "grade": "Grade 2"}
    )
    looked = bulk.check(w["c"], bulk_curriculum.OBJECTIVES, w["boss"], sent)
    assert looked["counts"] == {"ready": 2, "choice": 0, "already": 0, "no": 0}
    first, second = (r["goes"] for r in looked["rows"])
    code = first.split()[1]
    assert code.startswith("LO-G2-U") and second.split()[1] == f"LO-G2-U{int(code[7:]) + 1:03d}"
    assert first == f"Adds {code} to G2 {w['word']}, Made-up unit: {title} (Conceptual)"
    assert w["c"].execute("select 1 from learning_objective where title = %s", (title,)).fetchone() is None

    bulk.load(w["c"], bulk_curriculum.OBJECTIVES, w["boss"], sent)
    made = (
        w["c"]
        .execute("select * from learning_objective where tenant_id = %s and title = %s", (w["t"], title))
        .fetchone()
    )
    assert (made["code"], made["source"], made["subject_code"], made["signal"]) == (
        code,
        "person",
        "ENG",
        "Conceptual",
    )
    assert by_a_person(w["c"], w["t"], "learning_objective", code)  # a reload leaves it


def test_a_named_objective_is_only_filled_and_a_twin_waits(world):
    w = world
    named = _file(OBJ, {"code": w["lo"].lower(), "title": "Something else entirely", "unit": "Poems"})
    [row] = bulk.load(w["c"], bulk_curriculum.OBJECTIVES, w["boss"], named)["rows"]
    assert row["goes"] == f"Reads a short made-up poem aloud ({w['lo']}), unit filled, title left as it is"
    have = _row(w, "learning_objective", w["lo"])
    assert (have["unit"], have["title"]) == ("Poems", "Reads a short made-up poem aloud")
    assert by_a_person(w["c"], w["t"], "learning_objective", w["lo"])

    twin = _file(OBJ, {"title": "reads a short made-up poem aloud"})
    [wait] = bulk.check(w["c"], bulk_curriculum.OBJECTIVES, w["boss"], twin)["rows"]
    assert (wait["kind"], wait["why"]) == (
        "already",
        f"G2 {w['word']} already has this objective ({w['lo']}).",
    )
    anyway = _file(OBJ, {"title": "reads a short made-up poem aloud"}, r2={"anyway": True})
    assert bulk.check(w["c"], bulk_curriculum.OBJECTIVES, w["boss"], anyway)["rows"][0]["kind"] == "ready"


def test_a_bad_objective_row_is_refused_in_words_and_only_a_coordinator_uploads(world):
    w = world
    sent = _file(
        OBJ,
        {"title": "A", "grade": "G42"},
        {"title": "B", "subject": "Astrology"},
        {"title": "C", "signal": "Huge"},
        {"title": "Carries the one in a made-up sum"},
        {"title": "D", "code": "LO-G2-NOPE"},
        {"title": ""},
    )
    why = [r["why"] for r in bulk.check(w["c"], bulk_curriculum.OBJECTIVES, w["boss"], sent)["rows"]]
    assert why[0].startswith("G42 is not a grade of the school")
    assert why[1].startswith("Astrology is not a subject of the school")
    assert why[2] == "signal is one of Foundational, Conceptual, Procedural, Application, Stretch, not Huge."
    assert why[3] == "Uses Carries, a word the school does not use in the curriculum: reword it."
    assert why[4] == "There is no objective LO-G2-NOPE: leave code empty to add a new one."
    assert why[5] == "Fill in title."
    assert bulk.may(w["c"], bulk_curriculum.OBJECTIVES, w["boss"]) is True
    assert bulk.may(w["c"], bulk_activities.ACTIVITIES, w["educator"]) is False
    with pytest.raises(PermissionError, match="Only a coordinator uploads curriculum."):
        bulk.check(w["c"], bulk_curriculum.OBJECTIVES, w["educator"], _file(OBJ, {"title": "E"}))


def test_a_new_activity_is_tied_to_its_objectives_and_kept_as_a_persons(world):
    w = world
    name = f"Made-up rhyme hunt {w['tag']}"
    sent = _file(
        ACT, {"name": name, "objectives": f"{w['lo']}; {w['lo'].lower()}", "level_0": "Finds no rhyme."}
    )
    [row] = bulk.load(w["c"], bulk_activities.ACTIVITIES, w["boss"], sent)["rows"]
    code = row["goes"].split()[1]
    assert code.startswith("ACT-G2-U")
    assert row["goes"] == f"Adds {code} to G2 {w['word']}, Reading: {name}, tied to 1 objective"
    made = _row(w, "activity", code)
    assert (made["subject_code"], made["level_0"], made["source_file"]) == (
        "ENG",
        "Finds no rhyme.",
        "upload",
    )
    tie = db.one(w["c"], "select lo_code, source, ord from activity_objective where tenant_id = %s and activity_code = %s",
                 (w["t"], code))  # fmt: skip
    assert (tie["lo_code"], tie["source"], tie["ord"]) == (w["lo"], "person", 1)
    assert by_a_person(w["c"], w["t"], "activity", code)


def test_a_named_activity_is_only_filled_and_bad_ties_are_refused(world):
    w = world
    sent = _file(ACT, {"code": w["act"], "name": "Poem walk", "steps": "New steps", "level_0": "Walks past the poem.",
                       "objectives": w["lo"]})  # fmt: skip
    [row] = bulk.load(w["c"], bulk_activities.ACTIVITIES, w["boss"], sent)["rows"]
    assert row["goes"] == f"Poem walk ({w['act']}), steps left as it is, level 0 filled, tied to 1 objective"
    have = _row(w, "activity", w["act"])
    assert (have["steps"], have["level_0"]) == ("Old steps", "Walks past the poem.")

    bad = _file(ACT, {"name": "X", "objectives": "LO-G2-NOPE"}, {"name": "Y", "objectives": "A;B;C;D"},
                {"name": "Poem walk"})  # fmt: skip
    rows = bulk.check(w["c"], bulk_activities.ACTIVITIES, w["boss"], bad)["rows"]
    assert rows[0]["why"] == "LO-G2-NOPE is not an objective in the curriculum."
    assert rows[1]["why"] == "An activity is tied to at most 3 objectives: this row names 4."
    assert (rows[2]["kind"], rows[2]["why"]) == (
        "already",
        f"G2 already has an activity called Poem walk ({w['act']}).",
    )
