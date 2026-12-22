"""Ticket 09 (#1398) findings: where English needed more than rows. Each test failed on main and names the line that
kept English from being rows only; the prefactor on this branch makes gaps 1, 3b and 4 pass. Two stay open on purpose,
marked xfail (strict): gap 2 (prompt activation, the owner's call) and gap 3's shared cores (changing them changes every
live maths prompt's bytes). See docs/loop/handoff/curriculum-studio-t09.md. Nothing is called; all rolled back."""

import os

import pytest

from engine.adapters import llm
from engine.core import db, prompt_sheet, settings
from engine.curriculum import studio, studio_objectives
from engine.skills import rules

pytestmark = pytest.mark.skipif(not os.getenv("DATABASE_URL"), reason="needs DATABASE_URL (see .env.example)")

SUBJECT = "ENG"
SHEETS = ("skill.learning-objective", "statement_match")


@pytest.fixture
def seeded():
    """The school's database with the seed loaded as a deploy loads it (`engine load --settings`)."""
    with db.connect() as conn:
        t = conn.execute("select id from tenant where slug = %s", (db.tenant_slug(),)).fetchone()["id"]
        settings.load(conn, t)
        prompt_sheet.load(conn, t)
        yield conn, t
        conn.rollback()


@pytest.mark.parametrize("purpose", SHEETS)
def test_a_new_subjects_seeded_sheet_is_live_after_the_load(seeded, purpose):
    """Gap 1, engine/core/prompt_sheet.py:126,152: the load makes a seeded sheet active only when a core pins it, and
    every core pins NUM. English's v1 loads as a draft, so a run for English asks with the shared (maths) words."""
    conn, t = seeded
    assert prompt_sheet.sheet(conn, t, purpose, SUBJECT)["version"] == 1


# Gap 2 closed for step 3 on 17 Dec (skill.learning-objective v5 switched on, its SKILL.md `active: true`); step 4's
# statement_match stays the owner's call (rule 7).
@pytest.mark.parametrize(
    "purpose",
    [
        "skill.learning-objective",
        pytest.param(
            "statement_match",
            marks=pytest.mark.xfail(
                strict=True, reason="gap 2, open: activating step 4's prompt is the owner's call (rule 7)"
            ),
        ),
    ],
)
def test_steps_3_and_4_have_an_active_prompt_on_the_seeded_rows(seeded, purpose):
    """Gap 2 (every subject, maths too): supabase/seed/skills/learning-objective/SKILL.md:8 `active: false` and
    supabase/seed/prompts.json:3874,3925 (statement_match v1, v2 `active: false`). The Studio asks with the active
    prompt (studio_work.py:47,76, no version), so steps 3 and 4 raise "no an active prompt" before any call."""
    conn, _ = seeded
    assert llm.active_prompt(conn, purpose, SUBJECT)["version"] == prompt_sheet.core_version(purpose)


@pytest.mark.xfail(
    strict=True,
    reason="gap 3, open: the shared cores hold maths' word rule; changing them changes "
    "every live maths prompt's bytes (handoff: the smallest future fix)",
)
@pytest.mark.parametrize("purpose", SHEETS)
def test_an_english_prompt_holds_no_maths_word_rule(seeded, purpose):
    """Gap 3: the cores carry maths' word rule ("exchange" or "regroup", never "borrow"):
    supabase/seed/skills/_frame/write.txt:18 and supabase/seed/prompts/statement_match.v2.txt:22."""
    conn, t = seeded
    conn.execute(
        "update prompt_sheet set active = true where tenant_id = %s and subject = %s and purpose = %s and version = 1",
        (t, SUBJECT, purpose),
    )
    assert "regroup" not in prompt_sheet.text(conn, t, purpose, SUBJECT)


def test_an_english_objective_about_borrowing_a_book_is_not_refused_by_code():
    """Gap 3b: lists.json banned "borrow" for every subject. Now its `banned_by_subject` rows hold each subject's words:
    English's run (step 3 reads the skill for the build's subject) passes a library objective; maths', and any check
    that names no subject, still refuse "borrow" (exchange or regroup)."""
    out = {"text": "The child asks the librarian in a full sentence to borrow a picture book.",
           "signal": "Application", "source": "school-syllabus", "source_text": ""}  # fmt: skip
    inputs = {"grade": "G2", "subject": "English", "text": "Library time", "siblings": [], "statements": []}
    assert rules.check(studio_objectives.skill(SUBJECT), inputs, out) == []
    for maths in (studio_objectives.skill("NUM"), studio_objectives.skill()):
        assert "uses 'borrow', which is never used" in rules.check(maths, inputs, out)


@pytest.mark.parametrize(
    ("step", "purpose"), [("objectives", "skill.learning-objective"), ("link", "statement_match")]
)
def test_the_studio_shows_and_prices_an_english_step_with_englishs_words(seeded, step, purpose):
    """Gap 4, engine/curriculum/studio.py:208-217 (`_prompt`): the run view's Prompt tab and step 4's price
    (`prompt_of`, studio_run.py:229, studio_sheet.py:191) read the shared prompt row, never the subject's sheet, so an
    English build shows and prices maths' words."""
    conn, t = seeded
    conn.execute(
        "update prompt_sheet set active = true where tenant_id = %s and subject = %s and purpose = %s and version = 1",
        (t, SUBJECT, purpose),
    )
    shown = studio.prompt_of(conn, t, step, SUBJECT)
    assert shown is not None
    assert prompt_sheet.sheet(conn, t, purpose, SUBJECT)["text"] in shown["text"]
