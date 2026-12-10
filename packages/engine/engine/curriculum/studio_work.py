"""A Studio run's work, in the background (ADR 0211, #1393): the step's engine function an item at a time, the pause
and the heartbeat checked between items, then the run's end: what it did, what its calls cost, and why it stopped in
plain words (the raw error on its `flow_run` row only). The work is the same engine functions the `curriculum run`
workflow calls (step 4 `stmt_match`, step 5 `units`, step 6 `lessons`, step 8 `link_questions`). Every call asks with the
build's subject, so the prompt is the core with that subject's live sheet (#1395)."""

import uuid
from typing import Any

from psycopg.types.json import Jsonb

from engine.adapters import llm, llm_budget
from engine.core import db
from engine.curriculum import lessons, studio, studio_objectives, studio_start, units
from engine.curriculum import link_questions as lq
from engine.curriculum.studio_run import PURPOSES, WHY, build_row, link_work, start
from engine.skills import machines, spend
from engine.w1_bank import lo_write
from engine.w1_bank import stmt_match as sm


def _paused(conn: db.Conn, run_id: str) -> bool:
    """Whether a person paused the run: checked between items, so the item in hand is finished and kept. Each check is
    the run's heartbeat too (its `updated_at`): a run quiet past the threshold has stalled."""
    return bool(
        db.one(
            conn,
            "update flow_run set updated_at = now() where id = %s returning result ->> 'paused' as p",
            (run_id,),
        )["p"]
    )


def _units(conn: db.Conn, tenant: db.Id, b: dict[str, Any], run_id: str, only: list[str]) -> int:
    """Step 5, code: each unplaced objective of the grade into its unit. One item: the whole plan."""
    plan = units.plan(conn, tenant, b["grade"], b["subject_code"])
    units.apply(conn, tenant, plan, by=f"studio run {run_id}")
    return sum(len(u.los) for u in plan.units)


def _objectives(conn: db.Conn, tenant: db.Id, b: dict[str, Any], run_id: str, only: list[str]) -> int:
    """Step 3: the build's waiting statements made lines (`studio_objectives.make_lines`), then each line of the subject and
    grade written as an objective by the skill, a line at a time, each kept as it is written (`lo_write`)."""
    by = f"studio run {run_id}"
    studio_objectives.make_lines(conn, tenant, b)
    conn.commit()
    sk, ask, done = (
        studio_objectives.skill(b["subject_code"]),
        machines.model_ask(conn, subject=b["subject_code"]),
        0,
    )
    for j in studio_objectives.jobs(conn, tenant, b, sk):
        if _paused(conn, run_id):
            break
        got = lo_write.run(sk, [j], {b["grade"]: lo_write.pool(conn, tenant, b["grade"])}, ask)
        if got.stopped:
            raise spend.SpendStop(got.stopped)
        lo_write.apply(conn, tenant, got, by)
        conn.commit()
        done += len(got.written)
    return done


def _lessons(conn: db.Conn, tenant: db.Id, b: dict[str, Any], run_id: str, only: list[str]) -> int:
    """Step 6: a lesson for each objective waiting for one (or only those named), an objective at a time, each kept
    as it is made."""
    ask, done = machines.model_ask(conn, subject=b["subject_code"]), 0
    for lo in only or [t.code for t in lessons.plan(conn, tenant, b["grade"])[0]]:
        if _paused(conn, run_id):
            break
        lessons.make(conn, tenant, b["grade"], ask, lo=lo)
        conn.commit()
        done += 1
    return done


def _link(conn: db.Conn, tenant: db.Id, b: dict[str, Any], run_id: str, only: list[str]) -> int:
    """Step 4: each statement asked and its matches kept as the machine's links of this run, a statement at a time."""
    los, askable = link_work(conn, tenant, b, only)
    ask, done = sm.asker(conn, None, None, b["subject_code"]), 0
    for st in askable:
        if _paused(conn, run_id):
            break
        sm.record(conn, tenant, uuid.UUID(run_id), sm.answer_or_refused(conn, st, los, ask, b["grade"]))
        conn.commit()
        done += 1
    return done


class _Paused(Exception):
    """A person paused the run: raised before the next item's first call, once the items before it are kept."""


def _questions(conn: db.Conn, tenant: db.Id, b: dict[str, Any], run_id: str, only: list[str]) -> int:
    """Step 8: `link_questions.link` for the grade, every kind of question to one objective. Its loop is its own, so the
    pause is checked as the asker reaches a new kind (`about`): what the kinds before it wrote is kept first."""
    base, asked = machines.model_ask(conn, subject=b["subject_code"]), []

    def ask(purpose: str, variables: dict[str, Any], about: str) -> dict[str, Any]:
        if not asked or asked[-1] != about:
            conn.commit()
            if _paused(conn, run_id):
                raise _Paused
            asked.append(about)
        return base(purpose, variables, about)

    try:
        rep = lq.link(conn, tenant, b["grade"], ask)
    except _Paused:
        conn.rollback()
        return len(asked)
    return rep.kinds - rep.left


_STEPS = {
    "objectives": _objectives,
    "link": _link,
    "units": _units,
    "lessons": _lessons,
    "questions": _questions,
}


def calls_cost(conn: db.Conn, step: str) -> float:
    """Rupees the calls of `step`'s purposes have cost in all (each call's own flow_run row, as the adapter keeps it)."""
    return float(
        db.one(
            conn,
            "select coalesce(sum(cost_inr), 0) as inr from flow_run where flow = any(%s)",
            (PURPOSES.get(step, []),),
        )["inr"]
    )


def _cause(e: Exception) -> str:
    """What stopped a run, as a key of `WHY`."""
    if isinstance(e, llm_budget.Refused | spend.SpendStop):
        return "money"
    return "model" if isinstance(e, llm.LLMError) else "other"


def work(tenant: db.Id, run_id: str) -> None:
    """The run's work, in the background: the step's engine function, then the run's end and what it did. A failure
    ends the run in error with why, keeping the items already finished, and frees the step to start again."""
    with db.connect() as conn:
        req = db.one(conn, "select request from flow_run where id = %s", (run_id,))["request"]
        began = calls_cost(conn, req["step"])
        said: dict[str, Any] = {}
        try:
            b = build_row(conn, tenant, req["build"])
            done, status, why = (
                _STEPS[req["step"]](conn, tenant, b, run_id, req.get("only") or []),
                "ok",
                None,
            )
        except Exception as e:  # the run says why; the request that started it has already answered
            conn.rollback()
            done, status, why = None, "error", str(e)[:2000]
            said = {"why": WHY[_cause(e)]}
        # what the run's calls cost: what its step's purposes cost now less what they had cost when it began
        conn.execute(
            "update flow_run set status = %s, error = %s, finished_at = now(), updated_at = now(),"
            " result = result || %s, idempotency_key = null, cost_inr = %s where id = %s",
            (
                status,
                why,
                Jsonb({"done": done} if status == "ok" else said),
                calls_cost(conn, req["step"]) - began,
                run_id,
            ),
        )
        conn.commit()
        paused = db.one(conn, "select result ->> 'paused' as p from flow_run where id = %s", (run_id,))["p"]
    if status == "ok" and not paused and req.get("then"):
        _then(tenant, req, run_id)


def _then(tenant: db.Id, req: dict[str, Any], run_id: str) -> None:
    """The next step a run was started with (`start(..., then=)`), as a run of its own, worked here; then the one after
    it. Step 4 of a build with strands chosen asks only about its strands' statements, and is passed over when none
    waits. A step refused (the cap, already running) ends the chain: the run that came before says why."""
    step, rest = req["then"][0], req["then"][1:]
    with db.connect() as conn:
        b = build_row(conn, tenant, req["build"])
        only = studio_start.link_only(conn, tenant, b) if step == "link" else []
    if only is None:  # nothing for the step to ask: the chain goes on to the next
        return _then(tenant, {**req, "then": rest}, run_id) if rest else None
    try:
        nxt = start(tenant, req["build"], step, req["by"], only, rest)
    except studio.Refused as no:
        with db.connect() as conn:
            conn.execute(
                "update flow_run set result = result || %s where id = %s",
                (Jsonb({"then_refused": str(no)}), run_id),
            )
            conn.commit()
        return None
    work(tenant, nxt)
    return None
