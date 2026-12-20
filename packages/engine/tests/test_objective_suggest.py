"""Ask AI to change an objective (engine/w1_bank/objective_suggest.py, ADR 0254): the code's checks on a proposal, and the
seeded prompt row, eval cases and bar it needs. No model is called here; the eval does that (`engine eval objective_suggest`)."""

import json

from engine.core import db
from engine.w1_bank.objective_suggest import MAX_WORDS, PURPOSE, problems

BEFORE = "The child adds two numbers up to 20."


def test_a_good_proposal_has_no_problems():
    assert problems(BEFORE, "The child adds two numbers up to 20 by counting on with counters.") == []


def test_each_failing_check_is_said_in_words():
    assert problems(BEFORE, "Adds numbers with counters.") == ['it does not start "The child"']
    assert problems(BEFORE, "The child adds numbers with counters") == ["it is not one finished sentence"]
    assert problems(BEFORE, "the child  adds two numbers up to 20.") == [
        'it does not start "The child"',
        "it is the same words as before",
    ]
    long = "The child " + " ".join(["counts"] * MAX_WORDS) + "."
    assert problems(BEFORE, long) == [f"it is {MAX_WORDS + 2} words, more than {MAX_WORDS}"]


def test_the_seed_holds_its_row_its_cases_and_its_bar():
    seed = db.REPO_ROOT / "supabase" / "seed"
    rows = [r for r in json.loads((seed / "prompts.json").read_text())["prompts"] if r["purpose"] == PURPOSE]
    # v1 seeded inactive; v2 made active once its eval met the bar (ADR 0254, PR 1680: scored 6/6). At most one is active.
    assert [r["version"] for r in rows] == [1, 2]
    assert sum(bool(r.get("active")) for r in rows) <= 1
    for r in rows:
        assert (seed / r["text_file"]).read_text().count("{{ask}}") == 1
    cases = json.loads((seed / "objective_suggest_gold.json").read_text())["cases"]
    assert len({c["id"] for c in cases}) == len(cases) >= 5
    bars = [
        t
        for t in json.loads((seed / "thresholds.json").read_text())["thresholds"]
        if t["key"] == f"eval.{PURPOSE}.passed"
    ]
    assert [b["value"] for b in bars] == [1]
