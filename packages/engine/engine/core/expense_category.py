"""The category an expense belongs to, read from what the person wrote about it (ADR 0220; Nimish 12 Dec: "educators can
write comments on nature of expenses and system should auto classify into categories and sub categories").

Words first: config `money.category_words` lists, for a category (and a sub-category of it, where one fits), the words that
name it. A note whose words all point to one category is sure of it. Only what the words leave unsure goes to the model, all
of a file's unsure rows in one call, with the `expense_category` prompt; until that prompt is seeded, has met its bars and
been made active (rule 7), nothing is asked of a model and the person picks. A suggestion is only that: the uploader sees it and may
change it, and the claim's approver may change it again."""

import json
import re
from collections.abc import Callable
from typing import Any, TypedDict, cast

from engine.adapters import llm
from engine.core import db, settings

PURPOSE = "expense_category"


class Guess(TypedDict):
    category: str
    subcategory: str | None
    sure: bool
    by: str  # "words" or "model"


def lists(conn: db.Conn) -> tuple[list[str], dict[str, list[str]]]:
    """The school's categories and the sub-categories each offers."""
    return (
        list(settings.config(conn, "money.categories", [])),
        dict(settings.config(conn, "money.subcategories", {})),
    )


def _said(text: str) -> str:
    return " " + " ".join(re.findall(r"[a-z0-9]+", text.lower())) + " "


def by_words(rules: list[dict[str, Any]], text: str) -> Guess | None:
    """The category the words of `text` name, sure when every rule they match names the same one; the sub-category when
    the matching rules name exactly one. None when no rule matches. Two categories named: the first is offered, unsure.
    A word inside a longer one that also matched counts for nothing ("repair" in "printer repair")."""
    said = _said(text)
    found = [(_said(w), r) for r in rules for w in r.get("words", []) if _said(w) in said]
    hits = [r for w, r in found if not any(w != longer and w in longer for longer, _ in found)]
    if not hits:
        return None
    named = list(dict.fromkeys(str(r["category"]) for r in hits))
    subs = {r.get("subcategory") for r in hits if r["category"] == named[0] and r.get("subcategory")}
    return {
        "category": named[0],
        "subcategory": next(iter(subs)) if len(subs) == 1 else None,
        "sure": len(named) == 1,
        "by": "words",
    }


Ask = Callable[[list[dict[str, Any]]], list[dict[str, Any]]]


def model_ask(conn: db.Conn, version: int | None = None) -> Ask:
    """The model asked once for many expenses: [{n, vendor, note}] → [{n, category, subcategory, sure}]."""
    cats, subs = lists(conn)
    generate = cast(Callable[..., dict[str, Any]], getattr(llm, "generate"))

    def ask(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out = generate(
            conn,
            PURPOSE,
            {"categories": json.dumps({c: subs.get(c, []) for c in cats}), "expenses": json.dumps(rows)},
            version=version,
            about="bulk expense upload",
        )
        return list(out.get("answers") or [])

    return ask


def active(conn: db.Conn) -> bool:
    """Whether a prompt is active for the model's part (rule 7: it is scored before it is)."""
    return bool(
        db.one(
            conn,
            "select exists (select 1 from prompt where purpose = %s and active) as on",
            (PURPOSE,),
        )["on"]
    )


def by_model(conn: db.Conn, ask: Ask, rows: list[dict[str, Any]]) -> dict[int, Guess]:
    """The model's guesses for rows [{n, vendor, note}], each held to the school's lists: a category it does not list is
    no guess, a sub-category not offered under the category is dropped."""
    cats, subs = lists(conn)
    out: dict[int, Guess] = {}
    for a in ask(rows):
        cat, sub = a.get("category"), a.get("subcategory")
        if cat not in cats:
            continue
        out[int(a.get("n", -1))] = {
            "category": str(cat),
            "subcategory": sub if sub in subs.get(str(cat), []) else None,
            "sure": bool(a.get("sure")),
            "by": "model",
        }
    return out


def suggest(conn: db.Conn, rows: list[dict[str, Any]], ask: Ask | None = None) -> dict[int, Guess]:
    """A guess for each row [{n, vendor, note}] the words or the model can make. The model is asked only for rows the
    words leave unsure, only when its prompt is active (or `ask` is given), and a failed call leaves those rows to the person."""
    rules = list(settings.config(conn, "money.category_words", []))
    out: dict[int, Guess] = {}
    for r in rows:
        g = by_words(rules, f"{r['vendor']} {r['note']}")
        if g:
            out[int(r["n"])] = g
    unsure = [r for r in rows if not (int(r["n"]) in out and out[int(r["n"])]["sure"])]
    if not unsure or (ask is None and not active(conn)):
        return out
    try:
        got = by_model(conn, ask or model_ask(conn), unsure)
    except llm.LLMError:
        return out
    for n, g in got.items():
        if g["sure"] or n not in out:
            out[n] = g
    return out
