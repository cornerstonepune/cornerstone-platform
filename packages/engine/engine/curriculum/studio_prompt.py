"""A step's prompt page in the Curriculum Studio (#1395, drawing s4; SPEC "Prompt = core + subject sheet"; ADR 0195, 0211).

An AI step's prompt is a locked core (git) plus the build's subject's sheet (rows of `prompt_sheet`, core/prompt_sheet.py).
Here a person with the `curriculum` right:

    reads    the core (read only) and every version of the subject's sheet, each with its scores and how much of the
             step's work made under it educators changed (the fix log, `curriculum_fix`)
    drafts   a new sheet version (`active = false`), kept as a fix of kind `prompt` (before: the version it was written
             from, after: the new words)
    tries    a draft on 3 of the build's objectives (or statements): a dry run in the background that shows what the
             model wrote and keeps nothing, priced by code and refused above the campaign's cap before any call
    scores   a draft on its skill's test cases (`engine skill eval`'s machinery, `skills/evals.evaluate`) in the
             background, as a `flow_run`, held to a ceiling of its code-priced worst case
    goes live with a version only through `make_live`: only when its last score meets every one of the skill's bars
             (`skill_bar.<name>.*`, checked by code again at that moment), recorded as a `flow_run` (who, when, the score
             it went live on, the bars, the version it replaced). Below a bar it is refused.

Every call of a try or a score asks with the draft sheet (`llm.generate(..., subject=, sheet=)`), so what is scored is
exactly what would run. A version's words are never rewritten (the table's trigger); a draft that is never made live
simply stays a draft.
"""

from datetime import datetime
from typing import Any

from psycopg.types.json import Jsonb

from engine.checks import bars
from engine.core import db, prompt_sheet
from engine.curriculum import studio, studio_fix, studio_run
from engine.curriculum import studio_sheet as sheet
from engine.curriculum.studio import Refused


def _windows(conn: db.Conn, tenant: db.Id, purpose: str, subject: str, versions: list[dict[str, Any]]):
    """[(version, live from, live until)] in order: each time a version went live (`make_live`), and before the first
    of those the version that was live then (the seeded one), from the start."""
    went = conn.execute(
        "select (request ->> 'version')::int as version, (request ->> 'was')::int as was, started_at from flow_run"
        " where tenant_id = %s and flow = %s and status = 'ok' and request ->> 'purpose' = %s"
        " and request ->> 'subject' = %s order by started_at",
        (tenant, sheet.LIVE, purpose, subject),
    ).fetchall()
    first = went[0]["was"] if went else next((v["version"] for v in versions if v["active"]), None)
    starts: list[tuple[int, datetime | None]] = [(int(first), None)] if first is not None else []
    starts += [(int(w["version"]), w["started_at"]) for w in went]
    return [(v, at, starts[i + 1][1] if i + 1 < len(starts) else None) for i, (v, at) in enumerate(starts)]


def _edited(conn: db.Conn, tenant: db.Id, s: dict[str, Any], b: dict[str, Any], windows) -> dict[int, dict]:
    """{version: {made, edited, share}}: of the build's machine rows of the writer step made while the version was live,
    how many a person fixed (the fix log, as the step's "AI kept as is" counts them). Code counts; nothing is guessed:
    a version no row was made under has no share."""
    found = studio.made_rows(conn, tenant, s["output_table"], b)
    machine = {r["key"]: r["made_at"] for r in found if r["machine"]}
    fixed = {
        r["target_key"]
        for r in conn.execute(
            "select target_key from curriculum_fix where tenant_id = %s and build_id = %s and step_key = %s"
            " and target_table = %s and coalesce(before, 'null') <> 'null' and before is distinct from after",
            (tenant, b["id"], s["writer"], s["output_table"]),
        )
    }
    out: dict[int, dict] = {}
    for version, start, end in windows:
        made = [
            k for k, at in machine.items() if (start is None or at >= start) and (end is None or at < end)
        ]
        edited = sum(k in fixed for k in made)
        out[version] = {"made": len(made), "edited": edited, "share": edited / len(made) if made else None}
    return out


def _subject(conn: db.Conn, tenant: db.Id, code: str) -> str:
    row = conn.execute(
        "select name from subject where tenant_id = %s and code = %s", (tenant, code)
    ).fetchone()
    return row["name"] if row else code


def page(conn: db.Conn, tenant: db.Id, build_id: str, step: str) -> dict[str, Any]:
    """What the prompt page shows for one step of one build: the core, the subject's sheet versions newest first each
    with its last score (and whether it met every bar), its educators' edit share and its state, the bars, the test
    cases, what a try and a score would cost, the last try, and the subject's other AI steps with their live sheet."""
    b = studio_run.build_row(conn, tenant, build_id)
    b = {**b, "id": str(b["id"])}
    s = sheet.step_of(conn, tenant, step)
    subject = b["subject_code"]
    sk = sheet.skill_of(s)
    held = sheet.held(conn, sk)
    versions = sheet.versions(conn, tenant, s["sheet_purpose"], subject)
    edits = (
        _edited(conn, tenant, s, b, _windows(conn, tenant, s["sheet_purpose"], subject, versions))
        if s["output_table"]
        else {}
    )
    out_versions = []
    for v in versions:
        scored = sheet.run_view(
            sheet.last(conn, tenant, sheet.SCORE, s["sheet_purpose"], subject, v["version"])
        )
        out_versions.append(
            {
                "version": v["version"],
                "text": v["text"],
                "active": v["active"],
                "made_by": str(v["made_by"]) if v["made_by"] else None,
                "at": v["created_at"].isoformat(),
                "score": scored,
                "edited": edits.get(v["version"]),
            }
        )
    others = []
    for r in conn.execute(
        "select key, name, prompt_purpose from curriculum_step where tenant_id = %s and kind = 'ai'"
        " and prompt_purpose is not null order by ord",
        (tenant,),
    ):
        if prompt_sheet.core_version(r["prompt_purpose"]) is None or r["key"] == step:
            continue
        live = next(
            (v["version"] for v in sheet.versions(conn, tenant, prompt_sheet.sheet_purpose(r["prompt_purpose"]), subject)
             if v["active"]),
            None,
        )  # fmt: skip
        others.append({"key": r["key"], "name": r["name"], "purpose": r["prompt_purpose"], "live": live})
    return {
        "build": b["id"],
        "subject": subject,
        "subject_name": _subject(conn, tenant, subject),
        "grade": b["grade"],
        "step": {k: s[k] for k in ("key", "name", "purpose", "sheet_purpose", "writer")},
        "core": prompt_sheet.core(s["purpose"]),
        "slot": prompt_sheet.SLOT,
        "versions": out_versions,
        "bars": held,
        "cases": sheet.cases(sk),
        "score_price": sheet.score_price(conn, sk) if sk else None,
        "try_price": sheet.try_price(conn, tenant, b, s),
        "tried": sheet.run_view(sheet.last(conn, tenant, sheet.TRY, s["sheet_purpose"], subject)),
        "others": others,
    }


def draft(
    conn: db.Conn, tenant: db.Id, build_id: str, step: str, text: str, by: db.Id, base: int | None
) -> int:
    """A new version of the build's subject's sheet for the step's prompt, not live, made by `by` from version `base`
    (the one the page showed; the live one when none): kept, with a fix of kind `prompt` in the same transaction.
    Returns its version. Refused for empty words, words that hold the core's slot, or words no different from `base`."""
    b = studio_run.build_row(conn, tenant, build_id)
    s = sheet.step_of(conn, tenant, step)
    subject, purpose = b["subject_code"], s["sheet_purpose"]
    words = text.replace("\r\n", "\n").strip()
    if not words:
        raise Refused(400, "A sheet needs words.")
    if prompt_sheet.SLOT in words:
        raise Refused(400, f"A sheet never holds {prompt_sheet.SLOT}: that is the core's place for it.")
    if len(words) > sheet.MAX_CHARS:
        raise Refused(400, f"A sheet is at most {sheet.MAX_CHARS:,} characters.")
    versions = sheet.versions(conn, tenant, purpose, subject)
    was = (
        sheet.version_of(conn, tenant, purpose, subject, base)
        if base is not None
        else next((v for v in versions if v["active"]), versions[0] if versions else None)
    )
    if was is not None and was["text"] == words:
        raise Refused(400, f"These are the words of version {was['version']}: nothing changed.")
    version = (versions[0]["version"] if versions else 0) + 1
    with conn.transaction():
        conn.execute(
            "insert into prompt_sheet (tenant_id, purpose, subject, version, text, active, made_by)"
            " values (%s, %s, %s, %s, %s, false, %s)",
            (tenant, purpose, subject, version, words, by),
        )
        studio_fix.record_fix(
            conn,
            tenant,
            build_id=str(b["id"]),
            step_key=s["key"],
            target_table="prompt_sheet",
            target_key=f"{purpose}/{subject}",
            kind="prompt",
            before={"version": was["version"], "text": was["text"]} if was else None,
            after={"version": version, "text": words},
            by=by,
            prompt_version=sheet.label(purpose, subject, was["version"]) if was else None,
        )
    return version


def make_live(
    conn: db.Conn, tenant: db.Id, build_id: str, step: str, version: int, by: db.Id
) -> dict[str, Any]:
    """Make sheet `version` the subject's live sheet for the step's prompt: only when its last score finished and meets
    every one of the skill's bars as they stand now (checked here by code, never taken from the page). The version live
    before stops being live in the same transaction, and a `flow_run` records who, when, the score it went live on, the
    bars and the version it replaced. Refused (409) when not scored, still scoring, below a bar, or already live."""
    b = studio_run.build_row(conn, tenant, build_id)
    s = sheet.step_of(conn, tenant, step)
    subject, purpose = b["subject_code"], s["sheet_purpose"]
    v = sheet.version_of(conn, tenant, purpose, subject, version)
    if v["active"]:
        raise Refused(409, f"Version {version} is already live.")
    sk = sheet.skill_of(s)
    if sk is None:
        raise Refused(
            409, f"{s['name']}'s sheet has no test cases the Studio can run, so it cannot go live from here."
        )
    scored = sheet.last(conn, tenant, sheet.SCORE, purpose, subject, version)
    if scored is None:
        raise Refused(409, f"Version {version} has not been scored. Score it first.")
    if scored["status"] == "running":
        raise Refused(409, f"Version {version} is still being scored.")
    if scored["status"] != "ok":
        raise Refused(409, f"Version {version}'s last score did not finish. Score it again.")
    held = sheet.held(conn, sk)
    scores = scored["result"].get("scores") or {}
    short = bars.short(scores, held)
    if short:
        raise Refused(409, f"Version {version} is below its bar: {'; '.join(short)}. It stays a draft.")
    was = next((x["version"] for x in sheet.versions(conn, tenant, purpose, subject) if x["active"]), None)
    with conn.transaction():
        conn.execute(
            "update prompt_sheet set active = false, updated_at = now() where tenant_id = %s and purpose = %s"
            " and subject = %s and active",
            (tenant, purpose, subject),
        )
        conn.execute(
            "update prompt_sheet set active = true, updated_at = now() where tenant_id = %s and purpose = %s"
            " and subject = %s and version = %s",
            (tenant, purpose, subject, version),
        )
        run = db.one(
            conn,
            "insert into flow_run (tenant_id, flow, trigger, request, status, started_at, finished_at)"
            " values (%s, %s, %s, %s, 'ok', clock_timestamp(), clock_timestamp()) returning id, started_at",
            (
                tenant,
                sheet.LIVE,
                f"studio:{by}",
                Jsonb(
                    {
                        "build": str(b["id"]),
                        "step": s["key"],
                        "purpose": purpose,
                        "subject": subject,
                        "version": version,
                        "was": was,
                        "by": str(by),
                        "score_run": str(scored["id"]),
                        "scores": scores,
                        "bars": held,
                    }
                ),  # fmt: skip
            ),
        )
    return {"version": version, "was": was, "at": run["started_at"].isoformat(), "record": str(run["id"])}
