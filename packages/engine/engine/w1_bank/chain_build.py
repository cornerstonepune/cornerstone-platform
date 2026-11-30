import json
import re
from collections.abc import Callable
from typing import Any

from engine.core import db, settings, skill_spec
from engine.skills import machines, rules, spend
from engine.skills.machines import Ask
from engine.w1_bank import chain_sheet, chain_sources

CeilingError = type(
    "CeilingError", (Exception,), {"__doc__": "The next call could pass the spend ceiling: not made."}
)
WRITE, PLACE = "objective-write", "place"
NUMBER = re.compile(r"\d+")


@rules.rule(WRITE)
def _write_faults(lists: dict[str, Any], inputs: dict[str, Any], out: dict[str, Any]) -> list[str]:
    """What code checks before the checker reads: one of objectives or none, "The child", no banned word, no number the
    line does not state, no repeat in the unit."""
    texts, faults = [o["text"] for o in out["objectives"]], []
    if bool(texts) == bool(out["none"]):
        faults.append("give either objectives or `none` (with its kind and reason), exactly one of the two")
    seen, line_numbers = {w.casefold() for w in inputs["written"]}, set(NUMBER.findall(inputs["line"]))
    for t in texts:
        if not t.startswith(lists["starts"]):
            faults.append(f"{t!r} does not begin {lists['starts'].strip()!r}")
        faults += [f"{t!r} uses {b!r}, which is not allowed" for b in rules.banned(t, lists["banned"])]
        if set(NUMBER.findall(t)) - line_numbers:
            faults.append(f"{t!r} states a number the line does not")
        if t.casefold() in seen:
            faults.append(f"{t!r} repeats an objective already written for the unit")
        seen.add(t.casefold())
    return faults


def _skills() -> dict[str, dict[str, Any]]:
    return {n: skill_spec.read(settings.SEED / "skills" / n) for n in (WRITE, PLACE)}


def estimate(conn: db.Conn, t: db.Id, unit: dict[str, Any], grade: str, subject: str) -> float:
    """Rupees the run is expected to cost, from seeded prices. Makes no model call."""
    sk, lines = _skills(), len(unit["lines"])
    retried = lines + lines // 5 + 1
    # a line writes about two objectives; each is placed twice; a retry one time in five; each outcome is placed once
    return round(
        spend.price(conn, sk[WRITE], False, retried)
        + spend.price(conn, sk[WRITE], True, retried)
        + spend.price(conn, sk[PLACE], False, 4 * lines + len(unit["ncert"]))
        + spend.price(conn, sk[PLACE], True, 4 * lines + len(unit["ncert"])),
        2,
    )


def _load(
    conn: db.Conn,
    t: db.Id,
    lines: list[dict[str, Any]],
    ncert: list[dict[str, Any]],
    grade: str,
    subject: str,
) -> None:
    """The unit's lines, and the published outcomes it is measured against, into framework_statement as written."""
    rows: list[dict[str, Any]] = []
    for n, name in enumerate(dict.fromkeys(ln["sub_unit"] for ln in lines), 1):
        rows.append({"subject": subject, "kind": "substrand", "text": name, "ord": n})
        at = len(rows) - 1
        rows += [{"subject": subject, "kind": "learning_objective", "text": ln["text"], "ord": ln["order"],
                  "parent": at} for ln in lines if ln["sub_unit"] == name]  # fmt: skip
    layout = json.loads((settings.SEED / "sources" / "layouts.json").read_text())["CS-SYLLABUS"]
    chain_sources.load(conn, t, {"framework": layout["framework"], "level": grade, "rows": rows})
    if ncert:
        code = settings.config(conn, chain_sheet.KEY.format(subject=subject))["exam"][0]["framework"]
        framework = settings.config(conn, f"chain.framework.{code}")
        if not framework:
            raise chain_sheet.SheetError(
                f"no framework row chain.framework.{code} for the published outcomes"
            )
        chain_sources.load(conn, t, {"framework": framework, "level": grade, "rows": [
            {"subject": subject, "kind": "learning_outcome", "text": n["text"], "note": n.get("competency"),
             "ord": i} for i, n in enumerate(ncert, 1)]})  # fmt: skip


def _place(sk: dict[str, Any], ask: Ask, s: chain_sheet.Sheet, grade: str, subject: str, source: str, wording: str,
           r: dict[str, Any], heading: str) -> None:  # fmt: skip
    """One written objective: its topic and its competency (or none, with the reason); held when either is refused."""
    given = {"grade": grade, "subject": subject, "text": wording, "unit": heading, "line": source}
    topic = _pick(
        sk[PLACE],
        ask,
        {**given, "what": "topic"},
        [{"code": x["code"], "name": x["name"], "what": ""} for x in s["topics"]],
    )
    comp = _pick(
        sk[PLACE],
        ask,
        {**given, "what": "competency"},
        [{"code": x["code"], "name": x["text"], "what": ""} for x in s["competencies"]],
    )
    faults = [*topic.faults, *comp.faults]
    if topic.status != "refused" and topic.output and not topic.output["choice"]:
        faults.append("no topic was chosen")
    if faults or not topic.output or not comp.output:
        r["held"].append({"source": source, "faults": faults})
        return
    r["objectives"].append({"code": chain_sources.code_of(grade, subject, [source], wording), "source": source,
        "wording": wording, "topic": topic.output["choice"][0], "competency": (comp.output["choice"] or [None])[0],
        "competency_reason": comp.output["reason"],
        "maker": "; ".join(f"skill.{n} v{sk[n]['version']} {sk[n]['writer_model']}" for n in (WRITE, PLACE)),
        "checker": "; ".join(f"skill.{n}.validate v{sk[n]['version']} {sk[n]['validator_model']}" for n in (WRITE, PLACE)),
        "checked": "pass"})  # fmt: skip


def _pick(
    skill: dict[str, Any], ask: Ask, inputs: dict[str, Any], options: list[dict[str, str]]
) -> machines.Outcome:
    """CHOOSE with two attempts: a refusal is asked once more, shown the faults found, then it stands."""
    out = machines.choose(skill, inputs, options, ask, about=inputs["text"], second_reader=True)
    if out.status == "refused":
        again = {**inputs, "failures": "; ".join(out.faults)}
        out = machines.choose(skill, again, options, ask, about=inputs["text"], second_reader=True)
    return out


def build(
    conn: db.Conn,
    t: db.Id,
    unit: dict[str, Any],
    grade: str,
    subject: str,
    ask: Ask,
    spent: Callable[[], float],
    max_inr: float,
) -> dict[str, Any]:
    """{spend_inr, objectives: [{code, source, wording, topic, competency, competency_reason, maker, checker, checked}],
    not_objectives: [{source, reason}], held: [{source, faults}], ncert: [{outcome, covered_by, gap}]}. `checked` is
    "pass" only from the checker; a row refused twice is in `held` and not in `objectives`. `spent` is the run's real
    spend so far, read before every call: at or past `max_inr`, CeilingError and no call."""
    s, sk = chain_sheet.sheet(conn, t, subject, grade), _skills()
    start = spent()

    def asked(purpose: str, variables: dict[str, Any], about: str) -> dict[str, Any]:
        if spent() >= max_inr:
            raise CeilingError(
                f"spend ₹{spent():.2f} has reached the ceiling of ₹{max_inr:.0f}: no call made"
            )
        return ask(purpose, variables, about)

    lines = sorted(unit["lines"], key=lambda ln: ln["order"])
    _load(conn, t, lines, unit["ncert"], grade, subject)
    r: dict[str, Any] = {"objectives": [], "not_objectives": [], "held": [], "ncert": []}
    shown = chain_sheet.shown(s)
    for line in lines:
        inputs = {"grade": grade, "subject": subject, "line": line["text"], "sub_unit": line["sub_unit"],
                  "siblings": [x["text"] for x in lines if x is not line],
                  "written": [o["wording"] for o in r["objectives"]], "rules": shown["rules"],
                  "examples": shown["examples"]}  # fmt: skip
        made = machines.write(sk[WRITE], inputs, asked, about=line["text"])
        if made.status != "ok" or not made.output:
            r["held"].append({"source": line["text"], "faults": made.faults})
        elif made.output["none"]:
            r["not_objectives"].append({"source": line["text"], "reason": made.output["none"]["reason"]})
        for o in made.output["objectives"] if made.output and made.status == "ok" else []:
            _place(sk, asked, s, grade, subject, line["text"], o["text"], r, line["sub_unit"])
    options = [{"code": o["code"], "name": o["wording"], "what": o["source"]} for o in r["objectives"]]
    for n in unit["ncert"]:
        got = _pick(
            sk[PLACE],
            asked,
            {"grade": grade, "subject": subject, "what": "covered_by", "text": n["text"]},
            options,
        )
        covered = got.output["choice"] if got.output and got.status != "refused" else []
        gap = (
            None
            if covered
            else (
                got.output["reason"]
                if got.status != "refused" and got.output
                else "not decided: " + "; ".join(got.faults)
            )
        )
        if got.status == "refused":
            r["held"].append({"source": n["text"], "faults": got.faults})
        r["ncert"].append({"outcome": n["text"], "covered_by": covered, "gap": gap})
    return {"spend_inr": round(spent() - start, 2), **r}
