"""The rubric and the loop (stage 0 of the maths engine plan): a checker fails work only on a numbered line of the
skill's standard when the skill says `rubric_strict`, the loop runs up to `rounds` checker rounds (at most three), and it
stops early when a round faults the same lines as the round before. No model is called: a made-up asker answers.
"""

from engine.core import settings, skill_spec
from engine.skills import evals, machines

LO = skill_spec.read(settings.SEED / "skills" / "learning-objective")
GOLD = evals.cases(LO, "gold.json")[0]
GOOD = GOLD["good"]
PASS = {"verdict": "pass", "faults": []}


def fail(*rules: str) -> dict:
    return {"verdict": "fail", "faults": [{"rule": r, "why": "made up for the test"} for r in rules]}


def asker(*replies):
    queue, asked = list(replies), []

    def ask(purpose, variables, about):
        asked.append(purpose)
        return queue.pop(0)

    ask.asked = asked  # type: ignore[attr-defined]
    return ask


def test_the_standard_lines_are_read_from_the_standard():
    assert machines.standard_lines(LO) == {str(n) for n in range(1, 11)}


def test_a_cited_line_is_found_in_the_ways_checkers_write_it():
    lines = {"3", "9"}
    for rule in (
        "Line 9: each keyword is said",
        "9. Each keyword",
        "Rule 3",
        "line 3 - steps",
        " 9 keywords",
    ):
        assert machines.cited_line(rule, lines), rule
    for rule in (
        "Real-life, drawn from everyday Indian life",
        "Keywords: each keyword",
        "Line 12: off the list",
    ):
        assert machines.cited_line(rule, lines) is None, rule


def test_without_rubric_strict_every_fault_still_fails_the_work():
    got = machines.write(LO, GOLD["input"], asker(GOOD, fail("Real-life, from everyday life"), GOOD, PASS))
    assert got.status == "ok" and got.calls == 4  # the off-rubric fault was held, so the writer tried again


def test_with_rubric_strict_a_fault_citing_no_line_does_not_fail_the_work_and_is_kept():
    strict = {**LO, "rubric_strict": True}
    got = machines.write(strict, GOLD["input"], asker(GOOD, fail("Real-life, from everyday life")))
    assert (got.status, got.calls) == ("ok", 2)
    assert got.off_rubric == ["Real-life, from everyday life: made up for the test"]
    assert got.by_rule == {"off": 1}


def test_with_rubric_strict_a_fault_on_a_line_still_fails_the_work():
    strict = {**LO, "rubric_strict": True}
    got = machines.write(
        strict, GOLD["input"], asker(GOOD, fail("Line 2: one action"), GOOD, fail("Line 2: one action"))
    )
    assert got.status == "refused" and got.by_rule == {"2": 2}


def test_the_default_is_one_retry_as_before():
    got = machines.write(LO, GOLD["input"], asker(GOOD, fail("Line 1: x"), GOOD, fail("Line 4: y")))
    assert got.status == "refused" and got.calls == 4


def test_rounds_three_gives_the_writer_a_third_try_when_each_round_moves():
    three = {**LO, "rounds": 3}
    ask = asker(GOOD, fail("Line 1: x"), GOOD, fail("Line 4: y"), GOOD, PASS)
    got = machines.write(three, GOLD["input"], ask)
    assert (got.status, got.calls) == ("ok", 6)


def test_a_round_that_repeats_the_last_rounds_lines_stops_the_loop():
    three = {**LO, "rounds": 3}
    ask = asker(GOOD, fail("Line 1: x"), GOOD, fail("Line 1: said again"), GOOD, PASS)
    got = machines.write(three, GOLD["input"], ask)
    assert (
        got.status == "refused" and got.calls == 4
    )  # no third writer call: the same line failed twice running


def test_rounds_never_go_past_three():
    many = {**LO, "rounds": 9}
    ask = asker(*[r for i in range(1, 6) for r in (GOOD, fail(f"Line {i}: x"))])
    got = machines.write(many, GOLD["input"], ask)
    assert got.status == "refused" and got.calls == 2 * machines.MAX_ROUNDS


def test_a_keyword_is_said_when_its_words_begin_the_steps_words_in_order():
    from engine.skills.rules import said as _said

    steps = "Count the costs; draw equal-group pictures and write a multiplication."
    for k in ("cost", "equal groups", "multiply", "Multiplication"):
        assert _said(k, steps), k
    for k in ("repeated addition", "groups equal", "share"):
        assert not _said(k, steps), k


def test_the_keyword_rule_runs_only_when_the_lists_ask_for_it():
    from engine.skills.rules_skills import _lesson_words

    lesson = skill_spec.read(settings.SEED / "skills" / "lesson")
    out = {**evals.cases(lesson, "gold.json")[0]["good"], "keywords": ["zebra"]}
    assert not any("zebra" in f for f in _lesson_words({**lesson["lists"], "keywords_said": False}, out))
    assert any("zebra" in f for f in _lesson_words({**lesson["lists"], "keywords_said": True}, out))
