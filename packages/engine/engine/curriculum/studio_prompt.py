"""A step's prompt page in the Curriculum Studio (#1395, drawing s4; SPEC "Prompt = core + subject sheet"; ADR 0195, 0211).

An AI step's prompt is a locked core (git) plus the build's subject's sheet (rows of `prompt_sheet`, core/prompt_sheet.py).
Here a person with the `curriculum` right:

    reads    the core (read only) and every version of the subject's sheet, each with its scores and how much of the
             step's work made under it educators changed (the fix log, `curriculum_fix`)
    drafts   a new sheet version (`active = false`), kept as a fix of kind `prompt` (before: the version it was written
             from, after: the new words)
    tries    a draft on a few of the build's objectives (or statements; `curriculum.studio.sheet_tries`): a dry run in the background that shows what the
             model wrote and keeps nothing, priced by code and refused above the campaign's cap before any call
    scores   a draft on its prompt's own eval (a skill's held cases, `engine skill eval`'s machinery; step 4's
             `engine eval statement_match`) in the background, as a `flow_run`, held to a ceiling of its code-priced worst case
    goes live with a version only through `make_live`: only when its last score, made against today's core, meets every
             bar (checked by code again at that moment, with the sheet's rows locked), recorded as a `flow_run` (who, when,
             the score it went live on, the bars, the version it replaced). Below a bar it is refused.

Every call of a try or a score asks with the draft sheet (`llm.generate(..., subject=, sheet=)`), so what is scored is
exactly what would run. A version's words are never rewritten (the table's trigger); a draft that is never made live
simply stays a draft.
"""

import re
from datetime import datetime
from typing import Any

from psycopg.errors import UniqueViolation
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


def _named(maker: str | None, s: dict[str, Any], subject: str) -> int | str | None:
    """The sheet version a row's maker names: a sheet label (`studio_sheet.label`) gives its version; the core's prompt
    version (`<purpose> v<core>`) or no maker at all gives "time" (the row says no sheet version, so the version live
    when it was made counts it); any other maker (an older prompt, code) gives None: not made with a sheet."""
    if not maker:
        return "time"
    p = re.escape(s["sheet_purpose"])
    if m := re.fullmatch(rf"{p} {re.escape(subject)} sheet v(\d+)", maker):
        return int(m[1])
    if m := re.fullmatch(rf"{p} v(\d+)", maker):
        return "time" if int(m[1]) == s["core_version"] else None
    return None


def _edited(conn: db.Conn, tenant: db.Id, s: dict[str, Any], b: dict[str, Any], windows) -> dict[int, dict]:
    """{version: {made, edited, share, by_time}}: of the build's machine rows of the writer step made under the version,
    how many a person fixed (the fix log, as the step's "AI kept as is" counts them: a row a person removed still
    counts). A row is placed by the version its maker names, else by its fix's; a row that names no sheet version is
    placed by when it was made (the version live then) and counted in `by_time`; a row made by another prompt or by
    code is not counted. Code counts; nothing is guessed: a version no row was made under has no share."""
    subject = b["subject_code"]
    found = {r["key"]: r for r in studio.made_rows(conn, tenant, s["output_table"], b) if r["machine"]}
    fixed = {
        r["target_key"]: r["prompt_version"]
        for r in conn.execute(
            "select target_key, prompt_version from curriculum_fix where tenant_id = %s and build_id = %s"
            " and step_key = %s and target_table = %s and coalesce(before, 'null') <> 'null'"
            " and before is distinct from after order by at desc",
            (tenant, b["id"], s["writer"], s["output_table"]),
        )
    }
    out: dict[int, dict] = {v: {"made": 0, "edited": 0, "by_time": 0} for v, _, _ in windows}
    for key in found.keys() | fixed.keys():
        row = found.get(key)
        named = _named((row["maker"] if row else None) or fixed.get(key), s, subject)
        by_time = named == "time"
        if by_time:  # placed by when it was made; a removed row's making time is gone with it
            at = row["made_at"] if row else None
            named = next((v for v, start, end in windows if at is not None and (start is None or at >= start)
                          and (end is None or at < end)), None)  # fmt: skip
        if not isinstance(named, int):
            continue
        tally = out.setdefault(named, {"made": 0, "edited": 0, "by_time": 0})
        tally["made"] += 1
        tally["edited"] += key in fixed
        tally["by_time"] += by_time
    return {
        v: {"made": t["made"], "edited": t["edited"], "share": t["edited"] / t["made"] if t["made"] else None,
            "by_time": t["by_time"]}
        for v, t in out.items()
    }  # fmt: skip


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
    held = sheet.held(conn, s)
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
    priced = (
        versions[0]["version"] if versions else None
    )  # a try or a score is of the newest version, the draft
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
        "core_mark": sheet.core_mark(
            s
        ),  # the cores a score here is made against; a score of other cores cannot go live
        "slot": prompt_sheet.SLOT,
        "versions": out_versions,
        "bars": held,
        "cases": sheet.cases(conn, tenant, s),
        "score_price": sheet.score_price(conn, tenant, b, s, priced),
        "try_price": sheet.try_price(conn, tenant, b, s, priced),
        "tries": sheet.tries(conn, s),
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
    if len(words) > sheet.max_chars(conn):
        raise Refused(400, f"A sheet is at most {sheet.max_chars(conn):,} characters.")
    sheet.lock(conn, tenant, purpose, subject)
    versions = sheet.versions(conn, tenant, purpose, subject)
    was = (
        sheet.version_of(conn, tenant, purpose, subject, base)
        if base is not None
        else next((v for v in versions if v["active"]), versions[0] if versions else None)
    )
    if was is not None and was["text"] == words:
        raise Refused(400, f"These are the words of version {was['version']}: nothing changed.")
    version = (versions[0]["version"] if versions else 0) + 1
    try:
        _keep(conn, tenant, b, s, words, by, was, version)
    except UniqueViolation as e:
        raise Refused(409, SAME_MOMENT) from e
    return version


SAME_MOMENT = "Someone else changed this sheet at the same moment. Look at it again, then try once more."


def _keep(conn: db.Conn, tenant: db.Id, b: dict[str, Any], s: dict[str, Any], words: str, by: db.Id,
          was: dict[str, Any] | None, version: int) -> None:  # fmt: skip
    """The new version and its fix, in one transaction."""
    subject, purpose = b["subject_code"], s["sheet_purpose"]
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


def make_live(
    conn: db.Conn, tenant: db.Id, build_id: str, step: str, version: int, by: db.Id, was: int | None = None
) -> dict[str, Any]:
    """Make sheet `version` the subject's live sheet for the step's prompt: only when its last score finished, was made
    against the cores as they are now, and meets every bar as it stands now (checked here by code, never taken from the
    page). The sheet's rows are locked first, so of two at once the second reads what the first did. `was`: the
    version the page showed live; refused when another went live since. The version live before stops being live in
    the same transaction, and a `flow_run` records who, when, the score it went live on, the bars and the version it
    replaced. Refused (409) when not scored, still scoring, scored on another core, below a bar, or already live."""
    b = studio_run.build_row(conn, tenant, build_id)
    s = sheet.step_of(conn, tenant, step)
    subject, purpose = b["subject_code"], s["sheet_purpose"]
    sheet.lock(conn, tenant, purpose, subject)
    v = sheet.version_of(conn, tenant, purpose, subject, version)
    if v["active"]:
        raise Refused(409, f"Version {version} is already live.")
    live = next((x["version"] for x in sheet.versions(conn, tenant, purpose, subject) if x["active"]), None)
    if was is not None and live != was:
        raise Refused(
            409, f"Version {live} went live meanwhile. Look at the versions again before you choose."
        )
    scored = sheet.last(conn, tenant, sheet.SCORE, purpose, subject, version)
    if scored is None:
        raise Refused(409, f"Version {version} has not been scored. Score it first.")
    if scored["status"] == "running":
        raise Refused(409, f"Version {version} is still being scored.")
    if scored["status"] != "ok":
        raise Refused(409, f"Version {version}'s last score did not finish. Score it again.")
    held = sheet.held(conn, s)
    scores = scored["result"].get("scores") or {}
    short = bars.short(scores, held)
    if short:
        raise Refused(409, f"Version {version} is below its bar: {'; '.join(short)}. It stays a draft.")
    if scored["request"].get("core") != sheet.core_mark(s):
        raise Refused(
            409,
            f"Version {version} was scored against an earlier core of {s['name']}. Score it again on today's core.",
        )
    record = {"build": str(b["id"]), "step": s["key"], "purpose": purpose, "subject": subject, "version": version,
              "was": live, "by": str(by), "score_run": str(scored["id"]), "scores": scores, "bars": held}  # fmt: skip
    try:
        with conn.transaction():
            _flip(conn, tenant, purpose, subject, version)
            run = db.one(
                conn,
                "insert into flow_run (tenant_id, flow, trigger, request, status, started_at, finished_at)"
                " values (%s, %s, %s, %s, 'ok', clock_timestamp(), clock_timestamp()) returning id, started_at",
                (tenant, sheet.LIVE, f"studio:{by}", Jsonb(record)),
            )
    except UniqueViolation as e:
        raise Refused(409, SAME_MOMENT) from e
    return {"version": version, "was": live, "at": run["started_at"].isoformat(), "record": str(run["id"])}


def _flip(conn: db.Conn, tenant: db.Id, purpose: str, subject: str, version: int) -> None:
    """The live version stops being live and `version` starts."""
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
