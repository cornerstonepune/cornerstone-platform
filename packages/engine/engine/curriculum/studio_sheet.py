"""What the Studio's prompt page reads about one step's subject sheet (#1395; studio_prompt.py is the page, studio_prompt_runs.py
a try and a score): the step and the sheet its prompt reads, the sheet's versions, the latest try, score or going-live of one, the
bars and test cases it is scored on, the core it is scored against, and what a try and a score would cost at worst, priced
by code.

A sheet is scored by its prompt's own eval: a skill's (`engine skill eval`, `skills/evals.evaluate`, bars
`skill_bar.<skill>.*`), or for step 4 the statement matcher's (`engine eval statement_match`,
`stmt_match.reference_scores`, bars `eval.statement_match.*`)."""

import hashlib
from typing import Any

from engine.checks import bars
from engine.core import db, prompt_sheet, settings, skill_spec
from engine.curriculum import studio, studio_run
from engine.curriculum.studio import Refused
from engine.skills import evals, spend
from engine.w1_bank import stmt_match as sm

TRY, SCORE, LIVE = "curriculum.studio.try", "curriculum.studio.score", "curriculum.studio.live"
# A skill's sheet is scored on the cases that score a skill: `held`, the default of `engine skill eval --split`
# (checks/cli_skill.py `eval_`) and `skills/evals.cases`' "held (only these score it)"; the tune half is what a prompt is
# tuned on. The smoke run has no halves and always runs whole. The statement matcher's eval has no split.
SPLIT = "held"
TRIES_KEY = "curriculum.studio.sheet_tries"  # a threshold row: how many items a try writes for
MAX_CHARS_KEY = "curriculum.studio.sheet_max_chars"  # a threshold row: the longest a sheet version may be
TRY_WRITERS = {
    "lessons": "objectives",
    "objectives": "objectives",
    "link": "statements",
}  # the steps a try can dry-run
STALLED = "The run stopped answering (its server may have restarted). Start it again."


def step_of(conn: db.Conn, tenant: db.Id, step: str) -> dict[str, Any]:
    """The step and the sheet its prompt reads: {key, name, purpose, sheet_purpose, writer (the step whose work the sheet
    makes), output_table, core_version}. Refused for a step with no prompt, or a prompt that is one piece."""
    row = conn.execute(
        "select key, name, prompt_purpose, output_table from curriculum_step where tenant_id = %s and key = %s",
        (tenant, step),
    ).fetchone()
    if row is None:
        raise Refused(404, "The chain has no such step.")
    purpose = row["prompt_purpose"]
    if not purpose:
        raise Refused(400, f"{row['name']} runs on no prompt: code or a person does it.")
    version = prompt_sheet.core_version(purpose)
    if version is None:
        raise Refused(400, f"{row['name']}'s prompt is one piece, with no subject sheet to change yet.")
    sheet_purpose = prompt_sheet.sheet_purpose(purpose)
    writer = (
        conn.execute(
            "select key, name, output_table from curriculum_step where tenant_id = %s and prompt_purpose = %s",
            (tenant, sheet_purpose),
        ).fetchone()
        or row
    )
    return {
        "key": row["key"],
        "name": row["name"],
        "purpose": purpose,
        "sheet_purpose": sheet_purpose,
        "writer": writer["key"],
        "output_table": writer["output_table"],
        "core_version": version,
    }


def skill_of(s: dict[str, Any]) -> dict[str, Any] | None:
    """The skill whose writer the sheet belongs to, None for a prompt that is not a skill (statement_match)."""
    if not s["sheet_purpose"].startswith(skill_spec.PREFIX):
        return None
    return skill_spec.read(settings.SEED / "skills" / s["sheet_purpose"].removeprefix(skill_spec.PREFIX))


def is_link(s: dict[str, Any]) -> bool:
    """Whether the sheet is the statement matcher's (step 4), scored by its own eval rather than a skill's."""
    return s["sheet_purpose"] == sm.PURPOSE


def core_mark(s: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """The cores a score of the sheet asks with, {purpose: {version, sha}}: the writer's and, for a skill, its checker's.
    A score counts only against the cores it was made with (`make_live`)."""
    out = {}
    for p in (s["sheet_purpose"], f"{s['sheet_purpose']}.validate"):
        version = prompt_sheet.core_version(p)
        if version is not None:
            out[p] = {"version": version, "sha": hashlib.sha256(prompt_sheet.core(p).encode()).hexdigest()}
    return out


def label(purpose: str, subject: str, version: int) -> str:
    """How the fix log and the version table name a sheet version: `<purpose> <subject> sheet v<N>`."""
    return f"{purpose} {subject} sheet v{version}"


def lock(conn: db.Conn, tenant: db.Id, purpose: str, subject: str) -> None:
    """Hold the sheet's rows until the caller's transaction ends: a second save or go-live waits, then reads what the
    first one wrote."""
    conn.execute(
        "select id from prompt_sheet where tenant_id = %s and purpose = %s and subject = %s for update",
        (tenant, purpose, subject),
    )


def versions(conn: db.Conn, tenant: db.Id, purpose: str, subject: str) -> list[dict[str, Any]]:
    return [
        dict(r)
        for r in conn.execute(
            "select version, text, active, made_by, created_at from prompt_sheet where tenant_id = %s and purpose = %s"
            " and subject = %s order by version desc",
            (tenant, purpose, subject),
        )
    ]


def version_of(conn: db.Conn, tenant: db.Id, purpose: str, subject: str, version: int) -> dict[str, Any]:
    found = next((v for v in versions(conn, tenant, purpose, subject) if v["version"] == version), None)
    if found is None:
        raise Refused(404, f"The {subject} sheet has no version {version}.")
    return found


def last(conn: db.Conn, tenant: db.Id, flow: str, purpose: str, subject: str, version: int | None = None):
    """The latest run of `flow` for the sheet (one version of it, when named), or None; `quiet` when it is still marked
    running with no heartbeat past the Studio's stale threshold."""
    return conn.execute(
        "select id, status, error, result, request, started_at, finished_at, cost_inr, trigger,"
        " updated_at < now() - make_interval(mins => %s) as quiet from flow_run"
        " where tenant_id = %s and flow = %s and request ->> 'purpose' = %s and request ->> 'subject' = %s"
        " and (%s::int is null or (request ->> 'version')::int = %s::int) order by started_at desc, created_at desc"
        " limit 1",
        (studio_run.stale_minutes(conn), tenant, flow, purpose, subject, version, version),
    ).fetchone()


def run_view(r: dict[str, Any] | None) -> dict[str, Any] | None:
    if r is None:
        return None
    state = {"ok": "done"}.get(r["status"], r["status"])
    stalled = state == "running" and r["quiet"]
    return {
        "id": str(r["id"]),
        "state": "stalled" if stalled else state,
        "version": int(r["request"]["version"]),
        "at": r["started_at"].isoformat(),
        "cost_inr": float(r["cost_inr"]) if r["cost_inr"] is not None else None,
        "why": STALLED if stalled else r["result"].get("why"),
        **{k: r["result"][k] for k in ("scores", "short", "outputs") if k in r["result"]},
    }


def held(conn: db.Conn, s: dict[str, Any]) -> dict[str, float]:
    """The bars the sheet is scored against: {measure: bar}."""
    if is_link(s):
        return bars.bars(conn, sm.PURPOSE)
    sk = skill_of(s)
    return settings.numbers(conn, f"skill_bar.{sk['name']}.") if sk else {}


def cases(conn: db.Conn, tenant: db.Id, s: dict[str, Any]) -> dict[str, int] | None:
    """How many test cases a score reads, by kind: a skill's good answers, planted faults and smoke run; or the
    statements the earlier machine links hold, which the statement matcher is scored against."""
    if is_link(s):
        return {"reference": len(sm.statements(conn, tenant, reference=True))}
    sk = skill_of(s)
    if sk is None:
        return None
    return {
        "good": len(evals.cases(sk, "gold.json", SPLIT)),
        "planted": len(evals.cases(sk, "planted_bad_gold.json", SPLIT)),
        "smoke": len(evals.cases(sk, "smoke.json")),
    }


def tries(conn: db.Conn, s: dict[str, Any]) -> dict[str, Any] | None:
    """How many items a try writes for and what they are ({count, of}); None for a step that is scored, not tried."""
    of = TRY_WRITERS.get(s["writer"])
    return {"count": int(settings.required(conn, TRIES_KEY)), "of": of} if of else None


def max_chars(conn: db.Conn) -> int:
    return int(settings.required(conn, MAX_CHARS_KEY))


def link_call(conn: db.Conn, tenant: db.Id, b: dict[str, Any], s: dict[str, Any], version: int | None,
              listed: int) -> float:  # fmt: skip
    """The worst one statement matcher call costs, by code: its prompt (the core and the sheet `version`, else the
    live one) and a statement with `listed` characters of objectives, at the model's price; what a call has cost so far
    when that is more. Refused (409) when it cannot be priced: never nothing."""
    p = studio.prompt_of(conn, tenant, s["writer"], b["subject_code"])
    if p is None:
        raise Refused(409, f"{s['name']} has no prompt yet, so it cannot be priced or run.")
    found = [v for v in versions(conn, tenant, s["sheet_purpose"], b["subject_code"])
             if v["version"] == version or (version is None and v["active"])]  # fmt: skip
    words = prompt_sheet.compose(prompt_sheet.core(s["purpose"]), found[0]["text"]) if found else p["text"]
    said = sm.statements(conn, tenant) + sm.statements(conn, tenant, reference=True)
    longest = max((len(st.text) for st in said), default=0)
    each = spend.price(
        conn, {"writer_model": p["model"], "standard": words}, False, extra_chars=longest + listed
    )
    paid = sm.each_inr(conn)
    each = max(each, paid[0] if paid else 0.0)
    if each <= 0:
        raise Refused(
            409, f"{s['name']}'s model {p['model']} has no price on record, so a call cannot be priced."
        )
    return each


def _listed(conn: db.Conn, tenant: db.Id, b: dict[str, Any], shortlist: bool) -> int:
    """The longest list of objectives one call of step 4 is given: a word shortlist (the eval) at most
    `stmt.shortlist_size` of the longest lines; else the grade's whole list in the subject (a Studio run, `--band`)."""
    los = sm.objectives(conn, tenant)
    if shortlist:
        lines = sorted((sm.listing_chars([(o, 0)]) for o in los), reverse=True)
        return sum(lines[: sm.size(conn, "stmt.shortlist_size", 8)])
    return sm.listing_chars([(o, 0) for o in los if o.band == b["grade"] and o.subject == b["subject_code"]])


def score_price(
    conn: db.Conn, tenant: db.Id, b: dict[str, Any], s: dict[str, Any], version: int | None = None
):
    """The worst a score can cost, by code: every call `evals.calls` counts, at `spend.price`; for step 4 one call a
    reference statement. None for a sheet with no eval."""
    if is_link(s):
        n = len(sm.statements(conn, tenant, reference=True))
        return n * link_call(conn, tenant, b, s, version, _listed(conn, tenant, b, True))
    sk = skill_of(s)
    if sk is None:
        return None
    goods = settings.config(conn, f"skill_goods.{sk['name']}") or {}
    return sum(
        spend.price(conn, sk, p.endswith(".validate"), n) for p, n in evals.calls(sk, SPLIT, goods).items()
    )


def try_price(conn: db.Conn, tenant: db.Id, b: dict[str, Any], s: dict[str, Any], version: int | None = None):
    """The worst a try can cost, by code: each of its items written, checked and retried once (a statement: one call,
    `link_call`). None for a step the Studio does not try."""
    t = tries(conn, s)
    if t is None:
        return None
    if is_link(s):
        return t["count"] * link_call(conn, tenant, b, s, version, _listed(conn, tenant, b, False))
    sk = skill_of(s)
    assert sk is not None
    return t["count"] * 2 * (spend.price(conn, sk, False) + spend.price(conn, sk, True))
