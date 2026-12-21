"""Draft a 1:1's summary and actions from its words (ADR 0275; Nimish, 21 Dec 2026: "log 1v1s in the system, either through a
transcript or through a voice note or as a recording, and the system is able to generate like the action items"). The coordinator
reads, changes and signs the draft on the page; the database keeps only what was signed (`one_to_one_sign`).

Pure, like `playbook_draft.py`: the route passes in `model` (the prompt `one_to_one_draft` through `adapters.llm`). No name goes to the
model: the two people in the talk become "the educator" and "the coordinator", any other member of staff "a colleague" and any child
"a child" (the school's name words, `ask.Names`). The code checks every draft before anyone sees it (`problems`): a summary, at most
MAX_ACTIONS actions, each with a title, an owner (the educator or the coordinator) and a due date 0 to MAX_DAYS days ahead (or none),
and no name. A draft that fails is refused in words, not shown."""

import re
from collections.abc import Callable
from typing import Any

from engine.core import settings
from engine.work.ask import Names, names_in

Model = Callable[[dict[str, str], int | None], dict[str, Any]]  # (variables, version) -> the model's JSON

PURPOSE = "one_to_one_draft"
MAX_WORDS = 60_000  # characters of the talk the model reads (about an hour of speech)
MIN_WORDS = 40
MAX_SUMMARY = 1500
MAX_ACTIONS = 12
MAX_TITLE = 200
MAX_DAYS = 90
WHO = ("educator", "coordinator")


class Refused(Exception):
    """Why no draft is shown, in words for the person, with the HTTP status the route answers."""

    def __init__(self, words: str, status: int = 422):
        super().__init__(words)
        self.status = status


def _stand_in(text: str, words: list[str], to: str) -> str:
    for w in sorted(words, key=len, reverse=True):
        text = re.sub(rf"(?<!\w){re.escape(w)}(?!\w)", to, text, flags=re.IGNORECASE)
    return text


def stand_ins(words: str, with_name: str, held_name: str, names: Names) -> str:
    """The talk with every name taken out: the two people by their part, then other staff and children."""
    text = _stand_in(words, Names([with_name]).kids, "the educator")
    text = _stand_in(text, Names([held_name]).kids, "the coordinator")
    text = _stand_in(text, names_in(text, names.kids), "a child")
    return _stand_in(text, names_in(text, names.staff), "a colleague")


def clean(out: dict[str, Any]) -> dict[str, Any]:
    """The model's JSON in the one shape the page takes; no judgement here."""
    actions = []
    for a in out.get("actions") or []:
        if not isinstance(a, dict):
            continue
        days = a.get("due_in_days")
        actions.append(
            {
                "title": " ".join(str(a.get("title", "")).split()),
                "who": str(a.get("who") or "").strip().lower(),
                "due_in_days": days if isinstance(days, int) and not isinstance(days, bool) else None,
            }
        )
    unclear = out.get("unclear")
    return {
        "summary": str(out.get("summary") or "").strip(),
        "actions": actions,
        "unclear": [" ".join(str(x).split()) for x in unclear if str(x).strip()]
        if isinstance(unclear, list)
        else [],
    }


def problems(draft: dict[str, Any], names: Names) -> list[str]:
    """Why a draft cannot be shown, in words; empty when it can."""
    out: list[str] = []
    if not draft["summary"]:
        out.append("it has no summary")
    if len(draft["summary"]) > MAX_SUMMARY:
        out.append(f"its summary is over {MAX_SUMMARY} characters")
    if len(draft["actions"]) > MAX_ACTIONS:
        out.append(f"it has {len(draft['actions'])} actions, more than {MAX_ACTIONS}")
    for i, a in enumerate(draft["actions"], 1):
        if not a["title"] or len(a["title"]) > MAX_TITLE:
            out.append(f"action {i} has no title or one over {MAX_TITLE} characters")
        if a["who"] not in WHO:
            out.append(f"action {i} has no owner ({a['who'] or 'none'})")
        d = a["due_in_days"]
        if d is not None and not 0 <= d <= MAX_DAYS:
            out.append(f"action {i} is due {d} days ahead (0 to {MAX_DAYS})")
    text = "\n".join([draft["summary"], *(a["title"] for a in draft["actions"]), *draft["unclear"]])
    if kids := names_in(text, names.kids):
        out.append(f"it names a child ({', '.join(kids)})")
    if crew := names_in(text, names.staff):
        out.append(f"it names a member of staff ({', '.join(crew)})")
    return out


def variables(talk: str, today: str) -> dict[str, str]:
    return {"words": talk, "today": today, "max_actions": str(MAX_ACTIONS), "max_days": str(MAX_DAYS)}


def ask_model(
    model: Model, talk: str, today: str, names: Names, version: int | None = None
) -> dict[str, Any]:
    """One draft for this talk, checked by code: the cleaned draft plus `problems`."""
    got = clean(model(variables(talk, today), version))
    return {**got, "problems": problems(got, names)}


def draft(
    model: Model, words: str, with_name: str, held_name: str, today: str, names: Names
) -> dict[str, Any]:
    """The talk's words answered with a draft summary and actions, or Refused. `model` raises its own errors (no active prompt, no
    credit): the route says them."""
    words = words.strip()
    if len(words) < MIN_WORDS:
        raise Refused("There are too few words to summarise. Record, upload or paste the talk first.")
    talk = stand_ins(words[:MAX_WORDS], with_name, held_name, names)
    got = ask_model(model, talk, today, names)
    if got["problems"]:
        raise Refused(
            "The AI's draft could not be used ("
            + "; ".join(got["problems"])
            + "). Try again, or write it yourself."
        )
    return {k: got[k] for k in ("summary", "actions", "unclear")}


def evaluate(model: Model, version: int | None = None) -> dict[str, Any]:
    """The fixed cases in supabase/seed/one_to_one_draft_gold.json, each answered once: a case passes when its draft passes every check
    by code, has at least `min_actions` actions, gives the educator and the coordinator the actions the case says (`educator_does`,
    `coordinator_does`: a word each action's title must hold) and its summary holds every word in `must` (case aside)."""
    gold = "one_to_one_draft_gold.json"
    names = Names(settings.seed(gold, "children"), settings.seed(gold, "staff"))
    rows = []
    for c in settings.seed(gold, "cases"):
        talk = stand_ins(c["words"], c["with"], c["held_by"], names)
        got = ask_model(model, talk, c.get("today", "Monday 21 December 2026"), names, version)
        miss: list[str] = []
        if len(got["actions"]) < c.get("min_actions", 1):
            miss.append(f"{len(got['actions'])} actions, wanted {c.get('min_actions', 1)}+")
        for who in WHO:
            for word in c.get(f"{who}_does", []):
                if not any(word.lower() in a["title"].lower() for a in got["actions"] if a["who"] == who):
                    miss.append(f"no {who} action about {word!r}")
        low = got["summary"].lower()
        miss += [f"summary misses {m!r}" for m in c.get("must", []) if m.lower() not in low]
        rows.append(
            {"case": c["id"], "title": f"{len(got['actions'])} actions", "problems": got["problems"] + miss}
        )
    passed = sum(1 for r in rows if not r["problems"])
    return {"n": len(rows), "passed": passed, "rows": rows}
