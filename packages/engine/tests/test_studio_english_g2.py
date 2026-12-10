"""Ticket 09 (#1398, goal C5, ADR 0211 item 1): a second subject adds rows, never code. English Grade 2 starts from Cambridge
Primary English 0058 through the Studio's own door (`POST /studio/builds`), and steps 3 to 5 run on the school's seeded
rows alone: the subject (supabase/seed/english/subject.json), the framework and its statements
(docs/crosswalk/tables/framework*.json), which framework is English's and which stages Grade 2 reads (`stmt.scope`,
`stmt.band_level` in supabase/seed/config.json), and English's own subject sheets for steps 3 and 4
(supabase/seed/sheets/ENG/). Nothing in this file names a row the seed does not hold.

The model is faked at the adapter's transport (`llm._dispatch`), so `llm.generate` composes each prompt for real: what
is asserted is the words that would have been sent. Nothing is called, nothing spent, everything rolled back.

Cambridge's words are filled as live holds them (see `_cambridge_words_as_live_holds_them`: stand-ins, as the PDF is
not reachable here). Two things the seed does not do, done here in the test's own transaction and listed as the ticket's findings
(docs/loop/handoff/curriculum-studio-t09.md; the failing proofs are tests/test_studio_english_gaps.py):
  * the prompts of steps 3 and 4 are made active, as an eval makes a prompt active (rule 7);
  * English's seeded sheets are made live, as the Studio's "Make live" does after a score.
"""

import json
import os
import re

import pytest

from engine.adapters import llm
from engine.core import prompt_sheet, settings
from tests import rows
from tests.studio_runs import H, _lead, _step
from tests.studio_runs import (
    engine as engine,  # the fixture: the website's calls and the work on the test's transaction
)

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

FW, GRADE, SUBJECT = "CAM-PRI-ENG-0058", "G2", "ENG"
# The prompts steps 3 and 4 ask with, and the sheet each reads (a checker reads its writer's).
STEP_PURPOSES = ("skill.learning-objective", "skill.learning-objective.validate", "statement_match")
SHEETS = ("skill.learning-objective", "statement_match")
PASS = {"verdict": "pass", "faults": []}
# Words only maths' sheets hold: none may reach an English prompt.
MATHS_ONLY = ("numbers to 1000", "hundreds, tens", "estimates, adds, subtracts")


def _cambridge_words_as_live_holds_them(conn) -> None:
    """Cambridge's words are never in this public repository: the seed holds each statement's code, place and the
    sha256 of its words, and `engine frameworks cambridge-words --apply` fills them into the private database from the
    recorded PDF (core/cambridge_words.py). That download is not reachable from the test machine, so each Grade 2
    statement of 0058 gets stand-in words here: its strand and a word made from its fingerprint (distinct, no digits)."""
    conn.execute(
        "update framework_statement set text = area || ' ' || translate(left(text_sha256, 10), '0123456789',"
        " 'ghijklmnop') where framework_code = %s and level_code = any(%s) and kind = 'learning_objective'"
        " and text is null and text_sha256 is not null",
        (FW, ["Stage 2", "Stage 3"]),
    )


def _go_live_as_an_eval_would(conn, t) -> None:
    """The seed as a deploy loads it (`engine load --settings`: settings, then the sheets), then the two findings, done here and nowhere else: the
    shared prompts of steps 3 and 4 active (at the version that is their core), English's seeded sheets live."""
    settings.load(conn, t)
    prompt_sheet.load(conn, t)
    for p in STEP_PURPOSES:
        conn.execute(
            "update prompt set active = (version = %s) where tenant_id = %s and purpose = %s and subject is null",
            (prompt_sheet.core_version(p), t, p),
        )
    conn.execute(
        "update prompt_sheet set active = true where tenant_id = %s and subject = %s and version = 1"
        " and purpose = any(%s)",
        (t, SUBJECT, list(SHEETS)),
    )


def _plain(line: str, words: int = 14) -> str:
    """A statement's words as an objective's tail: no digits, commas or joining words, so code's rules pass it."""
    kept = [w for w in re.sub(r"[\d,;:()'\"]", " ", line).split() if w.lower() not in {"and", "or", "then"}]
    return " ".join(kept[:words]).rstrip(".").lower()


def _model(monkeypatch) -> list[dict]:
    """The model, faked at its transport. Each call is recorded as {purpose, subject, sheet, text}; step 3's writer
    answers "The child shows how to <the line>", its checker passes, step 4 says the statement meets the first
    objective it was shown."""
    calls: list[dict] = []
    real_prompt, real_fill = llm.active_prompt, llm._fill

    def prompt(conn, purpose, subject=None, version=None, sheet=None):
        row = real_prompt(conn, purpose, subject, version, sheet)
        calls.append({"purpose": purpose, "subject": subject, "sheet": row.get("sheet"), "variables": None})
        return row

    def fill(text, variables):
        out = real_fill(text, variables)
        calls[-1].update(variables=variables, text=out)
        return out

    def transport(models, text, images, schema, effort=None, structured=False):
        call = calls[-1]
        v = call["variables"]
        if call["purpose"].endswith(".validate"):
            out = PASS
        elif call["purpose"] == "statement_match":
            first = v["candidates"].splitlines()[0].split("|")[0].strip()
            out = {
                "matches": [{"objective_code": first, "relation": "meets", "confidence": 0.9, "reason": "r"}]
            }
        else:
            inputs = v["inputs"] if isinstance(v["inputs"], dict) else json.loads(v["inputs"])
            line = inputs.get("part") or inputs["text"]
            out = {"text": f"The child shows how to {_plain(line)} with a picture prompt.", "signal": "Foundational",
                   "source": "school-syllabus", "source_text": inputs["text"], "confidence": "high",
                   "assumption": ""}  # fmt: skip
        return out, models[0], 20, 10, 10

    monkeypatch.setattr(llm, "active_prompt", prompt)
    monkeypatch.setattr(llm, "_fill", fill)
    monkeypatch.setattr(llm, "_dispatch", transport)
    return calls


def _waiting(conn, t) -> int:
    """Grade 2's 0058 statements (the levels `stmt.band_level` gives G2) that no English G2 objective holds yet."""
    from engine.curriculum import studio_objectives

    b = {"source_kind": "framework", "source_ref": FW, "grade": GRADE, "subject_code": SUBJECT, "strands": []}
    return len(studio_objectives.statements(conn, t, b, waiting=True))


def test_english_g2_from_cambridge_0058_reaches_gate_1_on_seeded_rows_with_english_prompts(
    engine, monkeypatch
):
    client, conn = engine
    t = rows.tenant(conn)
    _cambridge_words_as_live_holds_them(conn)
    _go_live_as_an_eval_would(conn, t)
    calls = _model(monkeypatch)
    lead = _lead(conn)
    waiting = _waiting(conn, t)
    assert waiting > 0, "the seed holds Grade 2's 0058 statements, none yet held by an English objective"

    got = client.post(
        "/studio/builds",
        headers=H,
        json={
            "actor": lead,
            "subject": SUBJECT,
            "grade": GRADE,
            "source_kind": "framework",
            "source_ref": FW,
            "strands": [],
        },  # fmt: skip
    )
    assert got.status_code == 202, got.text
    build = got.json()["build"]

    objectives = _step(client, lead, build, "objectives")
    assert objectives["run"]["state"] == "done", objectives["run"]
    assert _waiting(conn, t) == 0, "every Grade 2 statement of 0058 is now held by an English objective"
    made = conn.execute(
        "select count(*) as n from learning_objective where tenant_id = %s and band = %s and subject_code = %s"
        " and not retired and source_text like %s",
        (t, GRADE, SUBJECT, FW + " %"),
    ).fetchone()["n"]
    assert made == waiting
    link = _step(client, lead, build, "link")
    assert link["run"]["state"] == "done", link["run"]
    assert link["mappings"], "step 4 kept the machine's links to 0058"
    assert {m["statement"] for m in link["mappings"]} <= {
        r["code"] for r in conn.execute(
            "select code from framework_statement where framework_code = %s and level_code = any(%s)",
            (FW, ["Stage 2", "Stage 3"]),
        )
    }  # fmt: skip
    units = _step(client, lead, build, "units")
    assert units["run"]["state"] == "done", units["run"]
    assert units["count"] > 0 and all(a["code"].startswith("U-ENG-G2-") for a in units["answers"])
    for later in ("g1", "lessons", "questions"):
        assert _step(client, lead, build, later)["run"] is None, later  # the chain stopped at gate 1

    asked = [c for c in calls if c["subject"] == SUBJECT]
    assert {c["purpose"] for c in asked} == set(STEP_PURPOSES)
    assert [c for c in calls if c["subject"] != SUBJECT] == [], "every call of the build names English"
    for c in asked:
        sheet = prompt_sheet.sheet(conn, t, c["purpose"], SUBJECT)
        maths = prompt_sheet.sheet(conn, t, c["purpose"], "NUM")
        assert c["sheet"] == 1, c["purpose"]
        assert sheet["text"] in c["text"] and maths["text"] not in c["text"], c["purpose"]
        assert not [w for w in MATHS_ONLY if w in c["text"]], c["purpose"]
