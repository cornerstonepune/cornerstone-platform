"""Lesson drafts (ADR 0202) ask with the subject's newest seeded lesson sheet, so the second reader's fix in maths'
sheet v2 (PR 1449's lines) reaches the drafts while v1 stays the live, pinned sheet. No database, no call."""

from engine.core import prompt_sheet
from engine.curriculum import cli


def test_maths_drafts_ask_with_the_newest_sheet_which_holds_the_second_readers_fix():
    v = cli._draft_sheet("NUM")
    seeded = [
        s["version"]
        for s in prompt_sheet.seeded()
        if s["purpose"] == "skill.lesson" and s["subject"] == "NUM"
    ]
    assert v == max(seeded) >= 2  # the newest, whichever that is (v3 since the 17 Dec activity sheet)
    text = next(
        s["text"]
        for s in prompt_sheet.seeded()
        if s["purpose"] == "skill.lesson" and s["subject"] == "NUM" and s["version"] == v
    )
    assert "never a fault" in text


def test_a_subject_with_no_lesson_sheet_asks_with_none():
    assert cli._draft_sheet("ENG") is None
