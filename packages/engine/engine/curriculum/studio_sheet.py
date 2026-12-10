"""What the Studio's prompt page reads about one step's subject sheet (#1395; studio_prompt.py is the page, studio_prompt_runs.py
a try and a score): the step and the sheet its prompt reads, the sheet's versions, the latest try, score or going-live of one, the
skill's bars and test cases, and what a try and a score would cost at worst, priced by code."""

from typing import Any

from engine.core import db, prompt_sheet, settings, skill_spec
from engine.curriculum import studio
from engine.curriculum.studio import Refused
from engine.skills import evals, spend
from engine.w1_bank import stmt_match as sm

TRY, SCORE, LIVE = "curriculum.studio.try", "curriculum.studio.score", "curriculum.studio.live"
TRIES = 3  # a dry run writes for this many of the build's objectives (or statements)
SPLIT = (
    "all"  # a sheet is scored on every case of its skill: the good ones, the planted faults and the smoke run
)
MAX_CHARS = 20_000  # a sheet is a page of a subject's words, rules and examples, not a book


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


def label(purpose: str, subject: str, version: int) -> str:
    """How the fix log and the version table name a sheet version: `<purpose> <subject> sheet v<N>`."""
    return f"{purpose} {subject} sheet v{version}"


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
    """The latest run of `flow` for the sheet (one version of it, when named), or None."""
    return conn.execute(
        "select id, status, error, result, request, started_at, finished_at, cost_inr, trigger from flow_run"
        " where tenant_id = %s and flow = %s and request ->> 'purpose' = %s and request ->> 'subject' = %s"
        " and (%s::int is null or (request ->> 'version')::int = %s::int) order by started_at desc, created_at desc"
        " limit 1",
        (tenant, flow, purpose, subject, version, version),
    ).fetchone()


def run_view(r: dict[str, Any] | None) -> dict[str, Any] | None:
    if r is None:
        return None
    state = {"ok": "done"}.get(r["status"], r["status"])
    return {
        "id": str(r["id"]),
        "state": state,
        "version": int(r["request"]["version"]),
        "at": r["started_at"].isoformat(),
        "cost_inr": float(r["cost_inr"]) if r["cost_inr"] is not None else None,
        "why": r["result"].get("why"),
        **{k: r["result"][k] for k in ("scores", "short", "outputs") if k in r["result"]},
    }


def held(conn: db.Conn, sk: dict[str, Any] | None) -> dict[str, float]:
    """The skill's bars, `skill_bar.<name>.*`: {measure: bar}."""
    return settings.numbers(conn, f"skill_bar.{sk['name']}.") if sk else {}


def cases(sk: dict[str, Any] | None) -> dict[str, int] | None:
    """How many test cases a score reads, by kind: good answers, planted faults, the smoke run."""
    if sk is None:
        return None
    return {
        "good": len(evals.cases(sk, "gold.json", SPLIT)),
        "planted": len(evals.cases(sk, "planted_bad_gold.json", SPLIT)),
        "smoke": len(evals.cases(sk, "smoke.json")),
    }


def score_price(conn: db.Conn, sk: dict[str, Any]) -> float:
    """The worst a score can cost, by code: every call `evals.calls` counts, at `spend.price`."""
    goods = settings.config(conn, f"skill_goods.{sk['name']}") or {}
    return sum(
        spend.price(conn, sk, p.endswith(".validate"), n) for p, n in evals.calls(sk, SPLIT, goods).items()
    )


def try_price(conn: db.Conn, tenant: db.Id, b: dict[str, Any], s: dict[str, Any]) -> float | None:
    """The worst a try can cost, by code: each of its items written, checked and retried once (a statement: one call at
    what a call has cost so far). None for a step the Studio does not try."""
    if s["writer"] == "link":
        paid = sm.each_inr(conn)
        if paid:
            return TRIES * paid[0]
        p = studio.prompt_of(conn, tenant, "link", b["subject_code"])
        return (
            TRIES * spend.price(conn, {"writer_model": p["model"], "standard": p["text"]}, False)
            if p
            else 0.0
        )
    if s["writer"] not in ("lessons", "objectives"):
        return None
    sk = skill_of(s)
    assert sk is not None
    return TRIES * 2 * (spend.price(conn, sk, False) + spend.price(conn, sk, True))
