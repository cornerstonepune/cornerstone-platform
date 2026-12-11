"""A skill's `code_retries` gives a reply that code alone refused more writer-only tries; the validator's retry stays one.
No database: the asker is a script of replies."""

from engine.skills import machines

SKILL = {
    "name": "zz-code-retries",
    "lists": {},
    "contract": {
        "input": {"type": "object"},
        "output": {"type": "object", "required": ["x"], "properties": {"x": {"type": "integer"}}},
    },
}
OFF = {"y": 1}  # off the contract: code refuses it, no validator call
GOOD = {"x": 1}
PASS = {"verdict": "pass", "faults": []}
FAIL = {"verdict": "fail", "faults": [{"rule": "line 1", "why": "wrong"}]}


def _asker(replies):
    seen = []

    def ask(purpose, variables, about):
        seen.append((purpose, variables.get("failures")))
        return replies.pop(0)

    return ask, seen


def test_a_reply_code_refuses_gets_the_skills_extra_writer_tries_and_then_passes():
    ask, seen = _asker([OFF, OFF, OFF, GOOD, PASS])
    out = machines.write({**SKILL, "code_retries": 2}, {}, ask)
    assert out.status == "ok"
    assert out.calls == 5  # four writer calls, one validator call
    assert all("off its contract" in f for _, f in seen[1:4])  # each retry names what code found


def test_without_code_retries_a_skill_keeps_its_one_retry():
    ask, _ = _asker([OFF, OFF, GOOD, PASS])
    out = machines.write(SKILL, {}, ask)
    assert out.status == "refused" and out.calls == 2


def test_the_validator_still_refuses_after_one_retry_however_many_code_tries_a_skill_has():
    ask, _ = _asker([GOOD, FAIL, GOOD, FAIL, GOOD, PASS])
    out = machines.write({**SKILL, "code_retries": 2}, {}, ask)
    assert out.status == "refused" and out.calls == 4
    assert out.faults == ["line 1: wrong"]


def test_the_tries_are_bounded_one_first_try_the_code_tries_and_one_retry():
    ask, _ = _asker([OFF] * 10)
    out = machines.write({**SKILL, "code_retries": 2}, {}, ask)
    assert out.status == "refused" and out.calls == 4
