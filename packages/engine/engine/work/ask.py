"""The assistant staff can ask (ADR 0264; Nimish, 19 Dec 2026): "What do I teach tomorrow?", "How do I teach this lesson?",
"How is <child> doing?", "What is pending on me?", "Where is the instruction for <event>?", typed or spoken.

The code decides everything but the words. It reads the question's intent from the phrases in `seed/work_ask_words.json`, runs the fixed
reads of `ask_facts.py` as that person (only their classes, only their tasks), and gives the model only the facts, each with an id and
the record it came from. A child is "Child A" in everything the model sees and everything kept in `ask_log`; the website puts the
name back for the person who asked. The model's answer is checked by code before anyone sees it: it may only use the listed fact
ids, only the numbers the facts hold, no name, no ranking words; an answer that fails is replaced by the facts themselves. With no
facts, or for a child the person may not be told about, the answer is a fixed sentence and no model is called. Every question and
answer is logged.

Pure of adapters, like `playbook_draft.py`: the route passes in `model` (the prompt `work_ask` through `adapters.llm`)."""

import datetime as dt
import re
from collections.abc import Callable
from typing import Any

from psycopg.types.json import Json

from engine.core import db, settings
from engine.work import ask_facts as af
from engine.work.playbook_draft import names_in

Model = Callable[[dict[str, str], int | None], dict[str, Any]]  # (variables, version) -> the model's JSON

PURPOSE = "work_ask"
WORDS = "work_ask_words.json"
MAX_QUESTION = 500
MAX_ANSWER = 1500
STAND_IN = "Child A"


class Refused(Exception):
    """Why there is no answer, in words for the person, with the HTTP status the route answers."""

    def __init__(self, words: str, status: int = 422):
        super().__init__(words)
        self.status = status


def _words(key: str) -> Any:
    return settings.seed(WORDS, key)


# ---------------------------------------------------------------- who may ask


def _listed(value: Any, roles: set[str]) -> bool:
    """A pilot switch: "all", {"roles": "all"} or {"roles": [codes]}, met by the person's roles."""
    if value == "all":
        return True
    names = value.get("roles") if isinstance(value, dict) else None
    return names == "all" or bool(isinstance(names, list) and roles & set(names))


def open_to(conn: db.Conn, staff: Any) -> bool:
    """What `internal.ask_me()` says for the website, from the staff row: the right `work` in a role they hold, Work open to them
    (`work.on`) and the assistant open to them (`work.ask`)."""
    today = settings.school_today(conn)
    roles = af.role_codes(conn, staff, today)
    held = conn.execute(
        "select 1 from role ro where ro.tenant_id = (select tenant_id from staff where id = %s) and ro.code = any(%s)"
        " and 'work' = any(ro.rights) limit 1",
        (staff, sorted(roles)),
    ).fetchone()
    return (
        bool(held)
        and _listed(settings.config(conn, "work.on", "all"), roles)
        and _listed(settings.config(conn, "work.ask", None), roles)
    )


def _asked_today(conn: db.Conn, staff: Any) -> int:
    z = settings.ZONE_SQL
    return conn.execute(
        f"select count(*) as n from ask_log where staff_id = %s and (created_at at time zone {z})::date = (now() at time zone {z})::date",
        (staff,),
    ).fetchone()["n"]


# ---------------------------------------------------------------- reading the question


def intent_of(question: str) -> str:
    """The intent whose phrases the question holds most of (a tie goes to the earlier in the seed's `order`), else "unknown"."""
    low = " " + re.sub(r"[^a-z0-9' -]", " ", question.lower()) + " "
    best, top = "unknown", 0
    for name in _words("order"):
        n = sum(1 for p in _words("intents")[name] if p in low)
        if n > top:
            best, top = name, n
    return best


def wants_tomorrow(question: str) -> bool:
    return any(w in question.lower() for w in _words("tomorrow"))


def _stand_in_text(text: str, words: list[str], to: str) -> str:
    for w in sorted(words, key=len, reverse=True):
        text = re.sub(rf"(?<!\w){re.escape(w)}(?!\w)", to, text, flags=re.IGNORECASE)
    return re.sub(rf"(?:{re.escape(to)}\s+){{2,}}", to + " ", text).strip() if to == STAND_IN else text


class Plan:
    """What the code found for one question: the facts, the child stand-ins, and a fixed answer when no model is needed."""

    def __init__(self, question: str):
        self.facts = af.Facts()
        self.people: dict[str, str] = {}
        self.said: str | None = None
        self.question = question


def _child_plan(
    conn: db.Conn, tenant: db.Id, staff: Any, actor: str, p: Plan, today: dt.date, names: list[str]
) -> None:
    """The one child the question names, if the person may be told about them; otherwise a fixed sentence."""
    found = names_in(p.question, names)
    if not found:
        p.said = _words("which_child")
        return
    allowed = af.allowed_children(conn, staff, today)
    mine = sorted(af.child_candidates(conn, tenant, actor, found, sorted(allowed)))
    if not mine:
        p.said = _words("not_yours")
    elif len(mine) > 1:
        p.said = _words("several")
    else:
        p.people[STAND_IN] = mine[0]
        p.question = _stand_in_text(p.question, found, STAND_IN)
        p.facts = af.child_facts(conn, allowed[mine[0]], STAND_IN)


def make_plan(
    conn: db.Conn,
    tenant: db.Id,
    staff: Any,
    actor: str,
    question: str,
    intent: str,
    today: dt.date,
    names: list[str],
) -> Plan:
    p = Plan(question)
    forward = wants_tomorrow(question)
    on = today + dt.timedelta(days=1) if forward else today
    if intent == "plan":
        p.facts = af.plan_facts(conn, staff, on, forward)
    elif intent == "howto":
        p.facts = af.howto_facts(conn, staff, on, forward, question)
    elif intent == "pending":
        p.facts = af.pending_facts(conn, staff, today)
    elif intent == "instruction":
        p.facts = af.instruction_facts(conn, tenant, question, _words("stop_words"))
    elif intent == "child":
        _child_plan(conn, tenant, staff, actor, p, today, names)
    if intent != "child":
        # a name typed in any other question never goes further than here
        p.question = _stand_in_text(p.question, names_in(p.question, names), "a child")
    return p


# ---------------------------------------------------------------- the model's words, checked by code

NUMBER = re.compile(r"\d+(?:[.:]\d+)*")


def _scrub(text: str, names: list[str]) -> str:
    """A name the school's children carry, said in a fact someone typed (a task's title), becomes "a child"."""
    return _stand_in_text(text, names_in(text, names), "a child")


def variables(p: Plan, intent: str, today: dt.date, names: list[str]) -> dict[str, str]:
    facts = "\n".join(f"[{f.id}] {_scrub(f.text, names)}" for f in p.facts)
    return {"today": af.day_words(today), "question": p.question, "intent": intent, "facts": facts}


def problems(out: dict[str, Any], vars_: dict[str, str], ids: set[str], names: list[str]) -> list[str]:
    """Why the model's answer cannot be shown, in words; empty when it can."""
    answer, used = out.get("answer"), out.get("used")
    if not isinstance(answer, str) or not answer.strip():
        return ["it has no answer"]
    if not isinstance(used, list) or not used or not set(used) <= ids:
        return ["it names facts that were not given (or none)"]
    got: list[str] = []
    if len(answer) > MAX_ANSWER:
        got.append("it is too long")
    allowed = set(NUMBER.findall(vars_["facts"] + " " + vars_["question"] + " " + vars_["today"]))
    if extra := sorted(set(NUMBER.findall(answer)) - allowed):
        got.append(f"it has numbers the facts do not ({', '.join(extra)})")
    if kids := names_in(answer, names):
        got.append(f"it names a child ({', '.join(kids)})")
    low = answer.lower()
    if bad := [b for b in _words("banned") if b in low]:
        got.append(f"it says {bad[0]!r}")
    return got


def fallback(p: Plan) -> str:
    return _words("fallback") + "\n" + "\n".join(f"- {f.text}" for f in p.facts)


def ask_model(
    model: Model, p: Plan, intent: str, today: dt.date, names: list[str], version: int | None = None
) -> dict[str, Any]:
    """One answer from the model for these facts, checked: {"answer", "used", "problems"}."""
    vars_ = variables(p, intent, today, names)
    out = model(vars_, version)
    bad = problems(out, vars_, {f.id for f in p.facts}, names)
    return {
        "answer": str(out.get("answer") or ""),
        "used": list(out.get("used") or []),
        "problems": bad,
        "vars": vars_,
    }


# ---------------------------------------------------------------- one question


def _sources(p: Plan, used: list[str] | None) -> list[dict[str, Any]]:
    seen: dict[tuple, dict] = {}
    for f in p.facts:
        if f.source and (used is None or f.id in used):
            seen.setdefault((f.source["kind"], f.source["id"]), f.source)
    return list(seen.values())


def _fixed(intent: str, p: Plan) -> str:
    if p.said:
        return p.said
    if intent == "unknown":
        return _words("unknown") + "\n" + "\n".join(f"- {e}" for e in _words("examples"))
    return _words("nothing")[intent]


def _answer(
    model: Model, meta: dict, p: Plan, intent: str, today: dt.date, names: list[str]
) -> tuple[str, list[dict[str, Any]]]:
    from engine.adapters.llm import LLMError  # the adapter's error only: the model itself is passed in

    try:
        got = ask_model(model, p, intent, today, names)
    except LLMError as e:
        if str(e).startswith("no "):
            raise  # no active prompt: the route says the assistant is not switched on
        meta["model"] = None
        return fallback(p), _sources(p, None)
    if got["problems"]:
        meta["model"] = None
        return fallback(p), _sources(p, None)
    return got["answer"].strip(), _sources(p, got["used"])


def ask(
    conn: db.Conn, staff: Any, actor: str, question: str, model: Model, meta: dict[str, Any] | None = None,
    via: str = "text", today: dt.date | None = None,
) -> dict[str, Any]:  # fmt: skip
    """The question answered for `staff` and logged: {"id", "answer", "intent", "sources", "people"}. Refused in words when the
    assistant is not open to them, the question is empty or too long, or they have asked enough today."""
    meta = {} if meta is None else meta
    if not open_to(conn, staff):
        raise Refused("The assistant is not open to you yet.", 403)
    question = " ".join(question.split())
    if not question:
        raise Refused(_words("unclear_voice") if via == "voice" else "Type your question first.")
    if len(question) > MAX_QUESTION:
        raise Refused(f"Keep the question under {MAX_QUESTION} characters.")
    if _asked_today(conn, staff) >= int(settings.config(conn, "work.ask_daily_max", 60)):
        raise Refused(_words("daily"), 429)
    tenant = db.one(conn, "select tenant_id from staff where id = %s", (staff,))["tenant_id"]
    today = today or settings.school_today(conn)
    names = sorted(
        r["w"] for r in conn.execute("select w from pii.child_name_words(%s) w", (tenant,)).fetchall()
    )
    intent = intent_of(question)
    p = make_plan(conn, tenant, staff, actor, question, intent, today, names)
    if intent == "unknown" or p.said or not p.facts:
        answer, sources = _fixed(intent, p), _sources(p, None)
    else:
        answer, sources = _answer(model, meta, p, intent, today, names)
    kept = _stand_in_text(question, names_in(question, names), "a child") if not p.people else p.question
    row = conn.execute(
        "insert into ask_log (tenant_id, staff_id, question, via, intent, sources, people, answer, model, cost_inr, flow_run_id)"
        " values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) returning id::text as id",
        (
            tenant,
            staff,
            kept,
            via,
            intent,
            Json(sources),
            Json(p.people),
            answer,
            meta.get("model"),
            meta.get("cost_inr"),
            meta.get("flow_run_id"),
        ),
    ).fetchone()
    return {
        "id": row["id"],
        "answer": answer,
        "intent": intent,
        "sources": sources,
        "people": p.people,
        "question": kept,
    }


# ---------------------------------------------------------------- the eval


def evaluate(model: Model, version: int | None = None) -> dict[str, Any]:
    """The fixed cases in supabase/seed/work_ask_gold.json, each answered once: a case passes when its answer passes every check by
    code and holds every word the case says it must (`must`, case aside)."""
    cases = settings.seed("work_ask_gold.json", "cases")
    kids = settings.seed("work_ask_gold.json", "children")
    rows = []
    for c in cases:
        p = Plan(c["question"])
        for f in c["facts"]:
            p.facts.add(f["text"], {"kind": "task", "id": f["id"]})
        today = dt.date.fromisoformat(c["today"])
        got = ask_model(model, p, c["intent"], today, kids, version)
        low = got["answer"].lower()
        missing = [m for m in c.get("must", []) if m.lower() not in low]
        rows.append(
            {
                "case": c["id"],
                "title": got["answer"][:60].replace("\n", " "),
                "problems": got["problems"] + ([f"missing {missing}"] if missing else []),
            }
        )
    return {"n": len(rows), "passed": sum(1 for r in rows if not r["problems"]), "rows": rows}
