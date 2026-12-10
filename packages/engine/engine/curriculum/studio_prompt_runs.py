"""A try and a score of a subject sheet version from the Studio's prompt page (#1395), each a `flow_run` worked in the
background: priced by code first and refused (402) above the campaign's cap before any call; every call asks with that
version (`llm.generate(..., subject=, sheet=)`) and is held to the run's code-priced worst case as a ceiling. A try writes
for a few of the build's items (`curriculum.studio.sheet_tries`) and keeps nothing but its run; a score runs the
prompt's own eval: a skill's (`skills/evals.evaluate`, `engine skill eval`'s machinery, on the held cases) or step 4's
(`stmt_match.reference_scores`, `engine eval statement_match`'s).

One run at a time per flow, sheet and version (its idempotency key), so a run on one draft never holds another. A run
whose worker died stops holding its version once it has been quiet past the Studio's stale threshold: it is swept as a
step's run is (`studio_run.sweep`); a live run beats its heartbeat as it calls the model."""

import threading
import time
from collections.abc import Callable
from typing import Any

from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb

from engine.adapters import llm, llm_budget
from engine.checks import bars
from engine.core import db, settings
from engine.curriculum import lessons, studio_objectives, studio_run, studio_work
from engine.curriculum import studio_sheet as sheet
from engine.curriculum.studio import Refused
from engine.skills import evals, machines, spend
from engine.w1_bank import lo_write
from engine.w1_bank import stmt_match as sm


def _cap(conn: db.Conn, s: dict[str, Any], worst: float) -> None:
    """Refused (402) when the step's campaign cannot be counted or `worst` would take it past its cap."""
    studio_run.within_caps(conn, {s["writer"]: worst})


def _begin(conn: db.Conn, tenant: db.Id, flow: str, b: dict[str, Any], s: dict[str, Any], version: int,
           by: db.Id, worst: float, each: float | None = None) -> str:  # fmt: skip
    request = {
        "build": str(b["id"]),
        "step": s["key"],
        "purpose": s["sheet_purpose"],
        "subject": b["subject_code"],
        "version": version,
        "by": str(by),
        "ceiling_inr": worst,
        "each_inr": each,  # step 4: the worst one call costs, by code (its ceiling counts calls at it)
        "core": sheet.core_mark(s),  # the cores it asks with: a score counts only against these (`make_live`)
    }
    key = f"{s['sheet_purpose']}:{b['subject_code']}:{version}"
    studio_run.sweep(conn, tenant, flow, key)
    try:
        with conn.transaction():
            return str(
                db.one(
                    conn,
                    "insert into flow_run (tenant_id, flow, trigger, request, idempotency_key) values (%s, %s, %s, %s,"
                    " %s) returning id",
                    (tenant, flow, f"studio:{by}", Jsonb(request), key),
                )["id"]
            )
    except UniqueViolation as e:
        raise Refused(
            409, f"Version {version} is already being tried or scored; wait for it to finish."
        ) from e


def _scored_only(conn: db.Conn, tenant: db.Id, s: dict[str, Any]) -> Refused:
    names = [r["name"] for r in conn.execute(
        "select name from curriculum_step where tenant_id = %s and key = any(%s) order by ord",
        (tenant, list(sheet.TRY_WRITERS)),
    )]  # fmt: skip
    return Refused(
        400,
        f"{s['name']} is scored, not tried: its run writes as it goes, so it has no dry run yet. A try is offered for"
        f" {', '.join(names)}.",
    )


def start_try(conn: db.Conn, tenant: db.Id, build_id: str, step: str, version: int, by: db.Id) -> str:
    """A dry run of sheet `version` on a few of the build's items, as a `flow_run` the caller commits; `work_try` does it.
    Priced by code first and refused above the campaign's cap."""
    b = studio_run.build_row(conn, tenant, build_id)
    s = sheet.step_of(conn, tenant, step)
    sheet.version_of(conn, tenant, s["sheet_purpose"], b["subject_code"], version)
    worst = sheet.try_price(conn, tenant, b, s, version)
    if worst is None:
        raise _scored_only(conn, tenant, s)
    _cap(conn, s, worst)
    count = (sheet.tries(conn, s) or {"count": 1})["count"]
    return _begin(
        conn, tenant, sheet.TRY, b, s, version, by, worst, worst / count if sheet.is_link(s) else None
    )


def start_score(conn: db.Conn, tenant: db.Id, build_id: str, step: str, version: int, by: db.Id) -> str:
    """A score of sheet `version` on its eval's cases, as a `flow_run` the caller commits; `work_score` does it. Priced
    by code first and refused above the campaign's cap."""
    b = studio_run.build_row(conn, tenant, build_id)
    s = sheet.step_of(conn, tenant, step)
    sheet.version_of(conn, tenant, s["sheet_purpose"], b["subject_code"], version)
    worst, each = sheet.score_price(conn, tenant, b, s, version), None
    if worst is None:
        raise Refused(400, f"{s['name']}'s sheet has no test cases the Studio can run yet.")
    if sheet.is_link(s):
        n = sheet.cases(conn, tenant, s)["reference"]  # type: ignore[index]
        if not n:
            raise Refused(
                409,
                f"No statement has an earlier machine link yet, so {s['name']} has nothing to score against.",
            )
        each = worst / n
    _cap(conn, s, worst)
    return _begin(conn, tenant, sheet.SCORE, b, s, version, by, worst, each)


def _finish(
    conn: db.Conn, run_id: str, status: str, result: dict[str, Any], why: str | None, cost: float
) -> None:
    conn.execute(
        "update flow_run set status = %s, error = %s, finished_at = now(), updated_at = now(), idempotency_key = null,"
        " result = result || %s, cost_inr = %s where id = %s",
        (status, why, Jsonb(result), round(cost, 4), run_id),
    )
    conn.commit()


def _cause(e: Exception) -> str:
    if isinstance(e, llm_budget.Refused | spend.SpendStop | llm.LLMBudgetError):
        return "money"
    return "model" if isinstance(e, llm.LLMError) else "other"


def _work(tenant: db.Id, run_id: str, do) -> None:
    """A try's or a score's work in the background: what it found, or why it stopped in plain words (the raw error on
    the row only), and what its calls cost (its step's purposes' spend since it began, as a step's run counts it)."""
    with db.connect() as conn:
        req = {
            **db.one(conn, "select request from flow_run where id = %s", (run_id,))["request"],
            "run": run_id,
        }
        writer, began = (
            req["step"],
            None,
        )  # the writer step's calls are counted: a checker's sheet is its writer's
        try:
            s = sheet.step_of(conn, tenant, req["step"])
            writer = s["writer"]
            began = studio_work.calls_cost(conn, writer)
            b = studio_run.build_row(conn, tenant, req["build"])
            result, status, why = do(conn, tenant, b, s, req), "ok", None
        except Exception as e:  # the run says why; the request that started it has already answered
            conn.rollback()
            result, status, why = {"why": studio_run.WHY[_cause(e)]}, "error", str(e)[:2000]
        cost = studio_work.calls_cost(conn, writer) - began if began is not None else 0.0
        _finish(conn, run_id, status, result, why, cost)


def _heart(conn: db.Conn, run_id: str) -> Callable[[], None]:
    """The run's heartbeat (its `updated_at`), beaten as it calls the model at most twice within the stale threshold,
    on a connection of its own so the work's transaction keeps nothing it should not."""
    every, last, lock = studio_run.stale_minutes(conn) * 30, [time.monotonic()], threading.Lock()

    def beat() -> None:
        with lock:
            if time.monotonic() - last[0] < every:
                return
            last[0] = time.monotonic()
        with db.connect() as own:
            own.execute("update flow_run set updated_at = now() where id = %s", (run_id,))
            own.commit()

    return beat


def _ask(conn: db.Conn, s: dict[str, Any], req: dict[str, Any]) -> machines.Ask:
    """A skill's model, asked with the core and sheet version `req` names, held to the run's ceiling, beating its heart."""
    sk, beat = sheet.skill_of(s), _heart(conn, req["run"])
    assert sk is not None
    base = machines.model_ask(conn, s["core_version"], None, req["subject"], int(req["version"]))

    def ask(purpose: str, variables: dict[str, Any], about: str) -> dict[str, Any]:
        beat()
        return base(purpose, variables, about)

    return spend.capped(ask, conn, {sk["name"]: sk}, float(req["ceiling_inr"]), spend.started(conn))


def _link_capped(ask: sm.Ask, conn: db.Conn | None, limit: float, each: float, since: float,
                 spent: Callable[[], float] | None = None) -> sm.Ask:  # fmt: skip
    """The statement matcher's `ask`, but a call that could take the run past `limit` rupees raises `SpendStop` before
    it is made: what its calls have cost (`spent`, else step 4's purposes since `since`), or `each` a call made when
    that is more, plus `each` for this one."""
    made = [0]
    spent = spent or (lambda: studio_work.calls_cost(conn, "link") - since)  # type: ignore[arg-type]

    def guarded(variables: dict[str, object], about: str) -> dict[str, object]:
        if max(spent(), made[0] * each) + each > limit:
            raise spend.SpendStop(f"the next call could pass the ceiling of ₹{limit:.0f} ({sm.PURPOSE})")
        made[0] += 1
        return ask(variables, about)

    return guarded


def _link_ask(conn: db.Conn, s: dict[str, Any], req: dict[str, Any]) -> sm.Ask:
    """Step 4's model, asked with the core and sheet version `req` names, held to the run's ceiling, beating its heart."""
    base, beat = (
        sm.asker(conn, s["core_version"], None, req["subject"], int(req["version"])),
        _heart(conn, req["run"]),
    )

    def ask(variables: dict[str, object], about: str) -> dict[str, object]:
        beat()
        return base(variables, about)

    since = studio_work.calls_cost(conn, "link")
    return _link_capped(ask, conn, float(req["ceiling_inr"]), float(req["each_inr"]), since)


def _try(conn: db.Conn, tenant: db.Id, b: dict[str, Any], s: dict[str, Any], req: dict[str, Any]) -> dict:
    """What the draft writes for a few of the build's items; nothing is kept but this run's row."""
    outputs: list[dict[str, Any]] = []
    n = sheet.tries(conn, s)["count"]  # type: ignore[index]
    if s["writer"] == "lessons":
        sk, ask = sheet.skill_of(s), _ask(conn, s, req)
        for target in lessons.plan(conn, tenant, b["grade"], sk, limit=n, made_too=True)[0]:
            got = machines.write(sk, target.inputs, ask, about=target.code)  # type: ignore[arg-type]
            o = got.output or {}
            outputs.append({"about": target.code, "ok": got.status == "ok", "words": o.get("title") or "",
                            "more": o.get("outcome") or "", "faults": got.faults})  # fmt: skip
    elif s["writer"] == "objectives":
        sk, ask = sheet.skill_of(s), _ask(conn, s, req)
        assert sk is not None
        todo = studio_objectives.jobs(conn, tenant, b, sk)[:n]
        done = lo_write.run(sk, todo, {b["grade"]: lo_write.pool(conn, tenant, b["grade"])}, ask)
        if done.stopped:
            raise spend.SpendStop(done.stopped)
        outputs += [
            {"about": j["key"], "ok": True, "words": o["text"], "more": "", "faults": []}
            for j, o in done.written
        ]
        outputs += [
            {"about": j["key"], "ok": False, "words": "", "more": "", "faults": f} for j, f in done.refused
        ]
        outputs += [{"about": j["key"], "ok": False, "words": "", "more": "", "faults": [f"repeats {c}"]}
                    for j, c in done.repeats]  # fmt: skip
    else:  # step 4: a few of the build's statements, each held against every objective of the grade
        los = sm.objectives(conn, tenant)
        try:
            found, _ = sm.todo(conn, tenant, b["source_ref"], b["grade"], los)
        except ValueError as e:
            raise Refused(409, str(e)) from e
        ask = _link_ask(conn, s, req)
        for st in found[:n]:
            a = sm.answer_or_refused(conn, st, los, ask, b["grade"])
            outputs.append({"about": st.code, "ok": not a.problems,
                            "words": ", ".join(f"{m.code} {m.relation}" for m in a.matches) or "no objective",
                            "more": a.reason, "faults": a.problems})  # fmt: skip
    return {"outputs": outputs}


def _score(conn: db.Conn, tenant: db.Id, b: dict[str, Any], s: dict[str, Any], req: dict[str, Any]) -> dict:
    """The eval's measures for the draft, and each bar it falls short of (none: it may go live)."""
    if sheet.is_link(s):
        scores = sm.reference_scores(conn, tenant, _link_ask(conn, s, req))
    else:
        sk = sheet.skill_of(s)
        assert sk is not None
        goods = settings.config(conn, f"skill_goods.{sk['name']}") or {}
        scores = evals.evaluate(sk, _ask(conn, s, req), conn, sheet.SPLIT, goods)
    held = sheet.held(conn, s)
    return {"scores": scores, "short": bars.short(scores, held), "bars": held}


def work_try(tenant: db.Id, run_id: str) -> None:
    _work(tenant, run_id, _try)


def work_score(tenant: db.Id, run_id: str) -> None:
    _work(tenant, run_id, _score)
