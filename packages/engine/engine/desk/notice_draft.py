"""Draft a notice for me (ADR 0257; Nimish, 18 Dec 2026): on Parents › Notices a person speaks, uploads a voice note or types what
a notice is about, and the model writes its title and words. Nothing is written or sent here: the draft fills the form, the person
edits it, and publishing or sending goes through the ordinary doors (`notice_publish`, `message_draft`, the test and a founder's
approval). The model is given the person's words, today's date and the grades the school has; never a child, a parent or a name
from the school's records.

A recording is turned into words first (Sarvam, `adapters.speech`). Like the rest of the desk wing, this module imports no
adapter: the route passes in `model` (the prompt `notice_draft` through `adapters.llm`) and `hear` (speech to text), and turns
their errors into words. The code checks every draft before anyone sees it
(`problems`): a title of up to 60 characters, words of up to 1,000, and no placeholder in square brackets left for the
person to fill. A draft that fails is refused in words, not shown."""

import datetime as dt
import re
from collections.abc import Callable
from typing import Any

from engine.core import db, settings

Model = Callable[[dict[str, str], int | None], dict[str, Any]]  # (variables, version) -> the model's JSON
Hear = Callable[[bytes, str, list[str]], str]  # (audio, filename, words to listen for) -> what was said

PURPOSE = "notice_draft"
MAX_TITLE = 60
MAX_WORDS = 1000
MAX_ASK = 2000
MAX_AUDIO = 8 * 1024 * 1024
# Words to listen for, plus the school's grade names read from `grade`
HEARD_TERMS = ["Cornerstone", "Gurukul", "Neev", "Annual Day", "PTM"]


class Refused(Exception):
    """Why no draft is shown, in words for the person, with the HTTP status the route answers."""

    def __init__(self, words: str, status: int = 422):
        super().__init__(words)
        self.status = status


def problems(title: str, words: str) -> list[str]:
    """Why a draft cannot be shown, in words; empty when it can."""
    out: list[str] = []
    if not title.strip():
        out.append("it has no title")
    if len(title) > MAX_TITLE:
        out.append(f"its title is {len(title)} characters, more than {MAX_TITLE}")
    if not words.strip():
        out.append("it has no words")
    if len(words) > MAX_WORDS:
        out.append(f"its words are {len(words)} characters, more than {MAX_WORDS}")
    if re.search(r"\[(?:[A-Z][A-Za-z ]*|insert[^\]]*|date|time|name)\]", words + " " + title):
        out.append("it left a [placeholder] to fill")
    return out


def variables(ask: str, today: dt.date, grades: list[str]) -> dict[str, str]:
    """What the model reads: the person's words, today's date and the school's grades."""
    return {
        "ask": ask.strip(),
        "today": today.strftime("%A, %d %B %Y"),
        "grades": ", ".join(grades) or "(none)",
    }


def ask_model(model: Model, vars_: dict[str, str], version: int | None = None) -> dict[str, Any]:
    """One draft for these words, checked by code: {title, words, problems}."""
    out = model(vars_, version)
    title = " ".join(str(out.get("title", "")).split())
    words = str(out.get("words", "")).strip()
    return {"title": title, "words": words, "problems": problems(title, words)}


def heard(hear: Hear, audio: bytes, filename: str, grades: list[str] | None = None) -> str:
    """A recording's words, or Refused when it is too big. `hear`'s own error goes up to the route."""
    if len(audio) > MAX_AUDIO:
        raise Refused("The recording is over 8 MB. Keep it under two minutes.")
    return hear(audio, filename or "note.webm", HEARD_TERMS + (grades or [])).strip()


def draft(
    conn: db.Conn,
    t: db.Id,
    model: Model,
    hear: Hear,
    ask: str,
    audio: bytes | None = None,
    filename: str = "",
) -> dict[str, Any]:
    """A person's ask (typed, spoken or both) answered with a title and words, or Refused. `model` and `hear` raise their own
    errors (no active prompt, no credit, speech down): the route says them."""
    grades = [
        r["name"]
        for r in conn.execute(
            "select coalesce(name, code) as name from grade where tenant_id = %s order by ord", (t,)
        ).fetchall()
    ]
    said = heard(hear, audio, filename, grades) if audio else ""
    ask = "\n".join(x for x in (ask.strip(), said) if x)
    if not ask:
        raise Refused("Say or type what the notice is about.")
    if len(ask) > MAX_ASK:
        raise Refused(f"Keep it under {MAX_ASK} characters.")
    today = db.one(conn, f"select {settings.TODAY_SQL} as d")["d"]
    got = ask_model(model, variables(ask, today, grades))
    if got["problems"]:
        raise Refused(
            "The AI's draft could not be used ("
            + "; ".join(got["problems"])
            + "). Try saying it another way."
        )
    return {"title": got["title"], "words": got["words"], "heard": said}


def evaluate(model: Model, version: int | None = None) -> dict[str, Any]:
    """The fixed cases in supabase/seed/notice_draft_gold.json, each answered once: a case passes when its draft passes every
    check by code and its title or words carry every word the case says it must (`must`, case aside)."""
    cases = settings.seed("notice_draft_gold.json", "cases")
    rows = []
    for c in cases:
        vars_ = {"ask": c["ask"], "today": c["today"], "grades": c["grades"]}
        got = ask_model(model, vars_, version)
        text = f"{got['title']}\n{got['words']}".lower()
        missing = [m for m in c.get("must", []) if m.lower() not in text]
        rows.append(
            {
                "case": c["id"],
                "title": got["title"],
                "problems": got["problems"] + ([f"missing {missing}"] if missing else []),
            }
        )
    passed = sum(1 for r in rows if not r["problems"])
    return {"n": len(rows), "passed": passed, "rows": rows}
