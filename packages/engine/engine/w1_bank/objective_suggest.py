"""Ask AI to change an objective (Nimish, 17 Dec 2026): on the Curriculum Map's Edit objective, an educator says in plain words what
should change ("simpler for Grade 1", "say it is with objects, not on paper") and the model proposes new words for the objective,
with one line on what it changed. Nothing is written here: the person reads the proposal and saves it with the ordinary edit door
(`curriculum_edit.edit_objective`), so a person's words are always the last word. Only a coordinator may ask (the same gate as an
edit). The words the model is given are the objective, its unit, grades and Cambridge lines; never a child or a name.

The code checks every proposal before anyone sees it (`problems`): a sentence that starts "The child", short enough to read on a
card, and different from what it replaces. A proposal that fails is refused in words, not shown."""

import re
from typing import Any

from engine.adapters import llm
from engine.core import db, settings
from engine.w1_bank import curriculum_edit as edit

PURPOSE = "objective_suggest"
MAX_WORDS = 30
MAX_ASK = 500

_CAMBRIDGE = """
select s.code, coalesce(s.text, '') as words from objective_statement os
join framework_statement s on s.tenant_id = os.tenant_id and s.framework_code = os.framework_code and s.code = os.statement_code
where os.tenant_id = %s and os.lo_code = %s and os.relation in ('meets', 'partly_meets') order by s.code"""


def problems(before: str, after: str) -> list[str]:
    """Why a proposal cannot be shown, in words; empty when it can."""
    out: list[str] = []
    words = after.split()
    if not re.match(r"^The child\b", after.strip()):
        out.append('it does not start "The child"')
    if len(words) > MAX_WORDS:
        out.append(f"it is {len(words)} words, more than {MAX_WORDS}")
    if not after.strip().endswith("."):
        out.append("it is not one finished sentence")
    if " ".join(after.lower().split()) == " ".join(before.lower().split()):
        out.append("it is the same words as before")
    return out


def variables(conn: db.Conn, t: db.Id, code: str, ask: str) -> dict[str, str]:
    """What the model reads: the objective as it stands and the person's ask."""
    lo = edit.objective(conn, t, code)
    cam = conn.execute(_CAMBRIDGE, (t, code)).fetchall()
    return {
        "objective": lo["title"],
        "unit": lo["unit"] or "(no unit)",
        "grades": ", ".join(lo["grades"]),
        "subject": lo["subject"] or "",
        "cambridge": "\n".join(f"- {c['code']}: {c['words']}" for c in cam) or "(none linked)",
        "ask": ask.strip(),
    }


def ask_model(conn: db.Conn, vars_: dict[str, str], version: int | None = None) -> dict[str, Any]:
    """One proposal for these words, checked by code: {title, why, problems}."""
    out = llm.generate(conn, PURPOSE, vars_, version=version, about=vars_["objective"][:80])
    title = " ".join(str(out.get("title", "")).split())
    return {
        "title": title,
        "why": str(out.get("why", "")).strip(),
        "problems": problems(vars_["objective"], title),
    }


def suggest(conn: db.Conn, t: db.Id, staff: db.Id, code: str, ask: str) -> dict[str, Any]:
    """A coordinator's ask, answered with new words for the objective, or refused in words."""
    edit._guard(conn, staff)  # noqa: SLF001 — the same gate as an edit, asked first
    ask = ask.strip()
    if not ask:
        raise edit.Refused("Say what should change.")
    if len(ask) > MAX_ASK:
        raise edit.Refused(f"Keep the ask under {MAX_ASK} letters.")
    vars_ = variables(conn, t, code, ask)
    try:
        got = ask_model(conn, vars_)
    except llm.LLMError as e:
        if str(e).startswith("no "):  # no active prompt row yet: v1 waits for its eval (ADR 0254)
            raise edit.Refused("The AI helper is not switched on yet.", 503) from e
        raise edit.Refused(f"The AI could not answer just now: {e}", 503) from e
    if got["problems"]:
        raise edit.Refused(
            "The AI's words could not be used ("
            + "; ".join(got["problems"])
            + "). Try saying it another way.",
            422,
        )
    return {"code": code, "before": vars_["objective"], "title": got["title"], "why": got["why"]}


def evaluate(conn: db.Conn, version: int | None = None) -> dict[str, Any]:
    """The fixed cases in supabase/seed/objective_suggest_gold.json, each answered once: a case passes when its proposal passes
    every check by code and carries the words the case says it must (`must`, any one of them, case aside)."""
    cases = settings.seed("objective_suggest_gold.json", "cases")
    rows = []
    for c in cases:
        vars_ = {
            "objective": c["objective"],
            "unit": c["unit"],
            "grades": c["grades"],
            "subject": c["subject"],
            "cambridge": c["cambridge"],
            "ask": c["ask"],
        }
        got = ask_model(conn, vars_, version)
        missing = (
            []
            if not c.get("must") or any(m.lower() in got["title"].lower() for m in c["must"])
            else [f"none of {c['must']}"]
        )
        rows.append(
            {"case": c["id"], "title": got["title"], "why": got["why"], "problems": got["problems"] + missing}
        )
    passed = sum(1 for r in rows if not r["problems"])
    return {"n": len(rows), "passed": passed, "rows": rows}
