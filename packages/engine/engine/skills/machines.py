"""The two machines every skill runs on (CP-54, Nimish 16 Nov: one skill makes each kind of curriculum artefact, never a
prompt per grade or subject).

WRITE   a model drafts what the skill's standard asks, code checks it (`rules`), a validator reads it, and one retry names
        every failure. What still fails is refused and kept with its faults, for a person.
CHOOSE  code makes the list, a model picks from it or says none, code refuses a pick that is not on the list.

A model's number is never its last word: the rules compute what code can, and a reply off the contract's schema is a
refusal, not a guess. Calls go through `llm.generate`, so every one leaves a `flow_run` row with its cost, and the
campaign's cap (config `llm.campaigns`) stops them. The grade and the subject are inputs.
"""

import re
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import jsonschema

from engine.core import db, settings, skill_spec
from engine.skills import rules, rules_choose

Ask = Callable[[str, dict[str, Any], str], dict[str, Any]]  # (purpose, variables, what it is about) -> reply
RETRIES = 1  # one retry, naming the failures (the brief); never a loop (a skill may add code-only tries: `code_retries`)
# A skill may ask for more checker rounds (front matter `rounds`, 1 to MAX_ROUNDS): each round is one writer call and one
# checker call. A round that repeats the last round's faulted rules is no progress, so the item stops there.
MAX_ROUNDS = 3
STANDARD_LINE = re.compile(r"^(\d{1,2})\.\s", re.M)
CITED = re.compile(r"^\s*(?:line|rule|standard|point)?\s*(\d{1,2})\b", re.I)


class SkillRefusal(Exception):
    """What was given does not meet the skill's contract, or a reply could not be read: nothing is spent or written."""


@dataclass
class Outcome:
    status: str  # ok · none (a choice of nothing, which is an answer) · refused
    output: dict[str, Any] | None = None
    faults: list[str] = field(default_factory=list)
    calls: int = 0
    attempts: list[dict[str, Any]] = field(
        default_factory=list
    )  # every output tried, with its faults: kept for a person
    by_rule: Counter[str] = field(
        default_factory=Counter
    )  # checker faults per standard line ("9"), "off" for none
    off_rubric: list[str] = field(
        default_factory=list
    )  # checker faults citing no line of the standard (not held)


def standard_lines(skill: dict[str, Any]) -> set[str]:
    """The numbers of the standard's lines ("1. **One objective.** ..."): the rubric a checker may fail work on."""
    text = skill.get("standard") or ""
    start = text.find("## The standard")
    if start >= 0:
        end = text.find("\n## ", start + 1)
        text = text[start : end if end > 0 else len(text)]
    return set(STANDARD_LINE.findall(text))


def cited_line(rule: str, lines: set[str]) -> str | None:
    """The standard line a checker's fault cites ("Line 9: ...", "9. ...", "Rule 9"), or None when it cites none."""
    m = CITED.match(rule)
    return m.group(1) if m and m.group(1) in lines else None


def sort_faults(
    skill: dict[str, Any], faults: list[dict[str, str]]
) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    """(held, off): with front matter `rubric_strict`, a checker fails work only on a line of the standard; a fault
    citing no line is kept as off-rubric, for a person and for the prompt's next version, and does not fail the item.
    Without it every fault is held, as before."""
    if not skill.get("rubric_strict"):
        return faults, []
    lines = standard_lines(skill)
    held = [f for f in faults if cited_line(f["rule"], lines)]
    return held, [f for f in faults if not cited_line(f["rule"], lines)]


def _check_input(skill: dict[str, Any], inputs: dict[str, Any]) -> None:
    try:
        jsonschema.validate(inputs, skill["contract"]["input"])
    except jsonschema.ValidationError as e:
        raise SkillRefusal(f"{skill['name']}: input is off its contract: {e.message}") from e


def model_ask(
    conn: db.Conn,
    version: int | None = None,
    stage: str | None = None,
    subject: str | None = None,
    sheet: int | None = None,
) -> Ask:
    """The asker that calls the model through the adapter. A reply off its schema comes back as {"_refused": why}.
    `subject`: the run's subject, whose sheet the prompt is composed with (#1395; none: the shared words); `sheet`: one
    version of that sheet (a draft tried or scored)."""
    from engine.adapters import llm  # the one outside service, named only here

    def ask(purpose: str, variables: dict[str, Any], about: str) -> dict[str, Any]:
        school = {
            "school": settings.config(conn, "school.context") or "(not given)"
        }  # a row, read at every call
        try:
            return llm.generate(
                conn,
                purpose,
                {**school, **variables},
                version=version,
                stage=stage,
                about=about,
                subject=subject,
                sheet=sheet,
            )
        except llm.LLMSchemaError as e:
            return {"_refused": str(e)}

    return ask


def validate(skill: dict[str, Any], inputs: dict[str, Any], output: dict[str, Any], ask: Ask, about: str,
              options: str = "", reference: Any = None) -> list[str]:  # fmt: skip
    """The second reader. `reference` is the school's own piece of work for the same input, shown only to the validator
    (never to the writer): the work must be close to it in nature."""
    reply = ask(
        skill_spec.purpose(skill["name"], True),
        {
            "inputs": inputs,
            "output": output,
            "options": options or "(none: this skill writes)",
            "reference": reference or "(none given)",
        },
        about,
    )
    if "_refused" in reply:
        return [f"the validator's reply could not be read: {reply['_refused']}"]
    if reply["verdict"] != "fail":
        return []
    held, _off = sort_faults(skill, reply["faults"])
    return [f"{f['rule']}: {f['why']}" for f in held]


def _read(skill: dict[str, Any], shown: dict[str, Any], reply: dict[str, Any], ask: Ask, about: str, reference: Any,
          out: Outcome) -> list[str]:  # fmt: skip
    """The second reader inside WRITE: as `validate`, and it tallies the faulted lines and keeps the off-rubric ones."""
    got = ask(
        skill_spec.purpose(skill["name"], True),
        {
            "inputs": shown,
            "output": reply,
            "options": "(none: this skill writes)",
            "reference": reference or "(none given)",
        },
        about,
    )
    if "_refused" in got:
        return [f"the validator's reply could not be read: {got['_refused']}"]
    if got["verdict"] != "fail":
        return []
    held, off = sort_faults(skill, got["faults"])
    lines = standard_lines(skill)
    out.by_rule.update(cited_line(f["rule"], lines) or "off" for f in got["faults"])
    out.off_rubric += [f"{f['rule']}: {f['why']}" for f in off]
    return [f"{f['rule']}: {f['why']}" for f in held]


def rounds(skill: dict[str, Any]) -> int:
    """How many checker rounds a WRITE skill may use: front matter `rounds`, default one retry, never past MAX_ROUNDS."""
    return min(max(int(skill.get("rounds", RETRIES + 1)), 1), MAX_ROUNDS)


def write(skill: dict[str, Any], inputs: dict[str, Any], ask: Ask, about: str = "", reference: Any = None,
          seen: Callable[[dict[str, Any]], dict[str, Any]] | None = None) -> Outcome:  # fmt: skip
    """WRITE: draft, check by code, validate, retry once naming every failure. `seen` gives what the checks are shown
    for one reply (the inputs, plus what code looks up from the reply itself: the objectives nearest to it), so no
    checker is asked about something it was not shown (ADR 0102); the writer is given `inputs` as they are."""
    _check_input(skill, inputs)
    out, failures = Outcome("refused"), "none (a first attempt)"
    # `code_retries` (front matter, default 0): further tries for a reply that code alone refused (a count, a field,
    # its schema). Each is one writer call, no validator; the validator's own retry stays one. Bounded, never a loop.
    by_code = int(skill.get("code_retries", 0))
    by_reader = rounds(skill) - 1
    last_lines: set[str] | None = None
    while True:
        reply = ask(skill_spec.purpose(skill["name"]), {"inputs": inputs, "failures": failures}, about)
        out.calls += 1
        read = False
        if "_refused" in reply:
            faults = [f"the reply was off its schema: {reply['_refused']}"]
            out.attempts.append({"output": None, "faults": faults})
        else:
            try:
                jsonschema.validate(reply, skill["contract"]["output"])
                reply = rules.compute(skill, inputs, reply)  # what code computes is never the model's to say
                shown = seen(reply) if seen else inputs
                faults = rules.check(skill, shown, reply)
            except jsonschema.ValidationError as e:
                faults = [f"the reply is off its contract: {e.message}"]
            if not faults:  # the validator reads only what code has passed
                faults = _read(skill, shown, reply, ask, about, reference, out)
                out.calls += 1
                read = True
            out.attempts.append({"output": reply, "faults": faults})
        if not faults:
            return Outcome("ok", reply, [], out.calls, out.attempts, out.by_rule, out.off_rubric)
        failures = "\n".join(f"- {f}" for f in faults)
        out.faults = faults
        if read:
            now = {cited_line(f, standard_lines(skill)) or f for f in faults}
            if now == last_lines:  # the same lines faulted twice running: another round would not move it
                break
            last_lines = now
        if not read and by_code:
            by_code -= 1
        elif by_reader:
            by_reader -= 1
        else:
            break
    out.output = out.attempts[-1]["output"]
    return out


def choose(skill: dict[str, Any], inputs: dict[str, Any], options: list[dict[str, str]], ask: Ask,
           about: str = "", second_reader: bool = False) -> Outcome:  # fmt: skip
    """CHOOSE: code answers first where it can (`rules_choose.first`), with no call; otherwise the model picks from
    `options` ({code, name, what}), the list code may have shortened, or none; a pick off the list is refused by code,
    and the reply's reason and confidence are put in the standard's form (`rules_choose.complete`)."""
    _check_input(skill, inputs)
    decided, options = rules_choose.first(skill, inputs, options)
    if decided is not None:
        return Outcome("ok", decided, calls=0)
    if not options:
        return Outcome("none", {"choice": [], "reason": "code found nothing to choose from"})
    listing = "\n".join(f"{o['code']} | {o['name']} | {o.get('what', '')}" for o in options)
    reply = ask(skill_spec.purpose(skill["name"]), {"inputs": inputs, "options": listing}, about)
    out = Outcome("refused", calls=1)
    if "_refused" in reply:
        out.faults = [f"the reply was off its schema: {reply['_refused']}"]
        return out
    faults = rules.choice_faults(skill, reply, {o["code"] for o in options})
    if not faults:
        reply = rules_choose.complete(skill, inputs, reply, options)
        faults = rules.check(skill, inputs, reply)
    out.output = reply
    if faults:
        out.faults = faults
        return out
    if second_reader:
        out.faults = validate(skill, inputs, reply, ask, about, listing)
        out.calls += 1
        if out.faults:
            return out
    out.status = "ok" if reply["choice"] else "none"
    return out
