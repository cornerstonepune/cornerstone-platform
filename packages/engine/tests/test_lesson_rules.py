"""The code rules and computed fields of the `lesson` skill (supabase/seed/skills/lesson)."""

import copy
import json
from pathlib import Path

import jsonschema
import pytest

from engine.skills.lesson_maths import evaluate, wrong_equations
from engine.skills.rules import check, compute

SEED = Path(__file__).resolve().parents[3] / "supabase/seed/skills/lesson"
LISTS = json.loads((SEED / "lists.json").read_text())
CONTRACT = json.loads((SEED / "contract.json").read_text())
SKILL = {"name": "lesson", "lists": LISTS}

INPUTS = {
    "grade": "Grade 2",
    "subject": "Maths",
    "objective": {"code": "M2.AD.3", "text": "The child adds two 2-digit numbers", "unit": "Addition"},
    "cambridge": [{"code": "2Nc.05", "words": "add two numbers", "match": "strong"}],
    "before": [{"code": "M2.AD.2", "text": "The child adds within 20"}],
    "after": [{"code": "M2.AD.4", "text": "The child subtracts"}],
    "question_kinds": [],
    "misconceptions": [
        {"code": "MC1", "name": "n", "description": "d", "repair_hint": "h", "wrong_answers": 4}
    ],
    "engage_kinds": ["game", "story"],
    "catalogue": ["tens and ones blocks", "number line"],
    "book_pages": ["Maths book p. 12"],
    "minutes_min": 40,
    "minutes_max": 50,
}
OUTPUT = {
    "lo_code": "M2.AD.3",
    "title": "Adding two 2-digit numbers",
    "outcome": "The child can add two 2-digit numbers within 100.",
    "prior": ["M2.AD.2"],
    "keywords": ["add", "tens", "ones"],
    "engage_kind": "story",
    "engage": {
        "minutes": 4,
        "steps": ["Tell the story of two children buying 47 and 38 balloons at a fair."],
    },
    "understand": {
        "minutes": 25,
        "steps": [
            "Show 47 with tens and ones blocks and add 38 more blocks.",
            "Ask the children to explain why ten ones are exchanged for one ten.",
            "Write 47 + 38 = 85 beside the blocks.",
        ],
    },
    "connect": {
        "minutes": 15,
        "steps": ["The children work in their maths book.", "Ask everyone: what is 6 × 4?"],
        "book_page": "Maths book p. 12",
    },
    "worked_examples": [
        {"part": "understand", "expr": "47 + 38", "answer": None},
        {"part": "connect", "expr": "6 × 4"},
    ],
    "misconception": {
        "code": "MC1",
        "says": "The child writes 47 + 38 = 715.",
        "response": "Show 7 + 8 = 15 with blocks and exchange ten ones for a ten.",
    },
    "materials": ["tens and ones blocks", "the board"],
    "minutes": 44,
    "sources_used": ["M2.AD.3", "2Nc.05", "M2.AD.2"],
    "confidence": "high",
    "assumption": "",
}


def run(**change):
    out = copy.deepcopy(OUTPUT)
    out.update(change)
    return check(SKILL, INPUTS, compute(SKILL, INPUTS, out))


def test_fixture_follows_the_contract():
    jsonschema.validate(INPUTS, CONTRACT["input"])
    jsonschema.validate(OUTPUT, CONTRACT["output"])


def test_good_lesson_has_no_faults():
    assert run() == []


def test_code_overwrites_answers():
    out = compute(
        SKILL, INPUTS, {**OUTPUT, "worked_examples": [{"part": "engage", "expr": "47 + 38", "answer": "99"}]}
    )
    assert out["worked_examples"][0]["answer"] == "85"
    bad = compute(SKILL, INPUTS, {**OUTPUT, "worked_examples": [{"part": "engage", "expr": "7 ÷ 2"}]})
    assert bad["worked_examples"][0]["answer"] is None


@pytest.mark.parametrize(
    ("expr", "want"),
    [
        ("2 + 3 × 4", "14"),
        ("(2 + 3) × 4", "20"),
        ("10 − 4", "6"),
        ("6 x 4", "24"),
        ("6 * 4", "24"),
        ("56 ÷ 8", "7"),
        ("56 / 8", "7"),
        ("100 - 20 - 30", "50"),
        ("2 × (3 + (4 − 1))", "12"),
    ],
)
def test_evaluate(expr, want):
    assert evaluate(expr) == want


@pytest.mark.parametrize("expr", ["7 ÷ 2", "5 ÷ 0", "2 +", "abc", "__import__('os')", "(2 + 3"])
def test_evaluate_faults(expr):
    with pytest.raises(ValueError):
        evaluate(expr)


def test_remainder_mode():
    assert evaluate("17 ÷ 5", remainder=True) == "3 r 2"
    assert evaluate("20 ÷ 5", remainder=True) == "4"
    assert wrong_equations("17 ÷ 5 = 3 r 2", remainder=True) == []
    assert wrong_equations("17 ÷ 5 = 3 r 1", remainder=True) == ["17 ÷ 5 = 3 r 1"]


def test_scanner():
    text = "Say 47 + 38 = 85, then 6 × 4 = 25 and (2 + 3) × 4 = 20. Then 9 − 4 = 6."
    assert wrong_equations(text) == ["6 × 4 = 25", "9 − 4 = 6"]


def rule_fires(fragment, **change):
    faults = run(**change)
    assert any(fragment in f for f in faults), faults


def with_steps(part, steps, **extra):
    return {part: {**OUTPUT[part], "steps": steps, **extra}}


def test_lo_code():
    rule_fires("lo_code", lo_code="M2.AD.9")


def test_outcome_start():
    rule_fires("outcome must begin", outcome="Children add two numbers well.")


def test_engage_kind_and_minutes():
    rule_fires("engage_kind", engage_kind="lecture")
    rule_fires("engage takes", **with_steps("engage", OUTPUT["engage"]["steps"], minutes=9))


def test_steps_count_and_words():
    rule_fires("0 steps", **with_steps("understand", []))
    rule_fires("7 steps", **with_steps("understand", ["Show blocks."] * 7))
    rule_fires("words; at most 25", **with_steps("understand", ["Show " + "blocks " * 30]))


def test_minutes():
    rule_fires("add up to", minutes=50)
    parts = {**with_steps("understand", OUTPUT["understand"]["steps"], minutes=40), "minutes": 59}
    rule_fires("outside 40 to 50", **parts)


def test_book_words_only_in_connect():
    rule_fires("understand uses 'page'", **with_steps("understand", ["Open the page."]))
    rule_fires("engage uses 'worksheet'", **with_steps("engage", ["Hand out a worksheet."]))


def test_connect_names_a_book():
    rule_fires("connect must name", **with_steps("connect", ["Children practise.", "Ask one exit question."]))


def test_book_page():
    rule_fires("book_page", **with_steps("connect", OUTPUT["connect"]["steps"], book_page="p. 99"))


def test_worked_example_not_computable():
    rule_fires("cannot be worked out", worked_examples=[{"part": "engage", "expr": "7 ÷ 2"}])


def test_wrong_equation_in_step_and_response():
    rule_fires("is wrong", **with_steps("understand", ["Write 47 + 38 = 86 on the board."]))
    rule_fires("is wrong", misconception={**OUTPUT["misconception"], "response": "Show 7 + 8 = 16."})


def test_misconception_says_may_be_wrong():
    assert run(misconception={**OUTPUT["misconception"], "says": "The child writes 7 + 8 = 78."}) == []


def test_keywords_and_prior():
    rule_fires("keywords", keywords=["add"])
    rule_fires("prior 'M9'", prior=["M9"])
    rule_fires("3 prior codes", prior=["M2.AD.2"] * 3)


def test_misconception_code():
    rule_fires("misconception code", misconception={**OUTPUT["misconception"], "code": "XX"})
    assert run(misconception={**OUTPUT["misconception"], "code": "new"}) == []


def test_materials():
    rule_fires("material 'laser'", materials=["laser"])


def test_school_words():
    rule_fires("'teacher'", **with_steps("understand", ["Ask the teacher to show blocks."]))
    rule_fires("'borrow'", title="How to borrow a ten")


def test_unfair_and_pronouns():
    rule_fires("sets one child against another", **with_steps("engage", ["Run a race to the board."]))
    rule_fires("never he or she", **with_steps("engage", ["Ask the child what she sees."]))


def test_sources_used():
    rule_fires("was not given", sources_used=["M2.AD.3", "ZZ"])
    rule_fires("must include the objective", sources_used=["2Nc.05"])


def test_a_missing_number_sum_is_not_read_as_its_tail():
    assert wrong_equations("Sums such as 400 + □ + 7 = 427 and □ − 3 = 5, then 6 × 4 = 25.") == ["6 × 4 = 25"]
