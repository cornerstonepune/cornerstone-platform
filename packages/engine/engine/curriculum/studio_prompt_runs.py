"""A try and a score of a subject sheet version from the Studio's prompt page (#1395), each a `flow_run` worked in the
background: priced by code first and refused (402) above the campaign's cap before any call; every call asks with that
version (`llm.generate(..., subject=, sheet=)`). A try writes for 3 of the build's items and keeps nothing but its run; a
score runs the skill's eval (`skills/evals.evaluate`, `engine skill eval`'s machinery) held to its worst case as a ceiling."""

from typing import Any

from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb

from engine.adapters import llm, llm_budget
from engine.checks import bars
from engine.core import db, settings
from engine.curriculum import lessons, studio_objectives, studio_run
from engine.curriculum import studio_sheet as sheet
from engine.curriculum.studio import Refused
from engine.skills import evals, machines, spend
from engine.w1_bank import lo_write
from engine.w1_bank import stmt_match as sm


def _cap(conn: db.Conn, s: dict[str, Any], worst: float) -> None:
    """Refused (402) when the step's campaign cannot be counted or `worst` would take it past its cap."""
    studio_run.within_caps(conn, {s["writer"]: worst})


def _begin(conn: db.Conn, tenant: db.Id, flow: str, b: dict[str, Any], s: dict[str, Any], version: int,
           by: db.Id, worst: float) -> str:  # fmt: skip
    request = {
        "build": str(b["id"]),
        "step": s["key"],
        "purpose": s["sheet_purpose"],
        "subject": b["subject_code"],
        "version": version,
        "by": str(by),
        "ceiling_inr": worst,
    }
    try:
        with conn.transaction():
            return str(
                db.one(
                    conn,
                    "insert into flow_run (tenant_id, flow, trigger, request, idempotency_key) values (%s, %s, %s, %s,"
                    " %s) returning id",
                    (
                        tenant,
                        flow,
                        f"studio:{by}",
                        Jsonb(request),
                        f"{s['sheet_purpose']}:{b['subject_code']}",
                    ),
                )["id"]
            )
    except UniqueViolation as e:
        raise Refused(409, "This sheet is already being tried or scored; wait for it to finish.") from e


def start_try(conn: db.Conn, tenant: db.Id, build_id: str, step: str, version: int, by: db.Id) -> str:
    """A dry run of sheet `version` on 3 of the build's items, as a `flow_run` the caller commits; `work_try` does it.
    Priced by code first and refused above the campaign's cap."""
    b = studio_run.build_row(conn, tenant, build_id)
    s = sheet.step_of(conn, tenant, step)
    sheet.version_of(conn, tenant, s["sheet_purpose"], b["subject_code"], version)
    worst = sheet.try_price(conn, tenant, b, s)
    if worst is None:
        raise Refused(400, f"Try is offered for steps 3, 4 and 6; {s['name']} is scored only.")
    _cap(conn, s, worst)
    return _begin(conn, tenant, sheet.TRY, b, s, version, by, worst)


def start_score(conn: db.Conn, tenant: db.Id, build_id: str, step: str, version: int, by: db.Id) -> str:
    """A score of sheet `version` on its skill's test cases, as a `flow_run` the caller commits; `work_score` does it.
    Priced by code first and refused above the campaign's cap."""
    b = studio_run.build_row(conn, tenant, build_id)
    s = sheet.step_of(conn, tenant, step)
    sheet.version_of(conn, tenant, s["sheet_purpose"], b["subject_code"], version)
    sk = sheet.skill_of(s)
    if sk is None:
        raise Refused(400, f"{s['name']}'s sheet has no test cases the Studio can run yet.")
    worst = sheet.score_price(conn, sk)
    _cap(conn, s, worst)
    return _begin(conn, tenant, sheet.SCORE, b, s, version, by, worst)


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
    the row only), and what its calls cost (the skills' spend since it began, `spend.spent`)."""
    with db.connect() as conn:
        req = db.one(conn, "select request from flow_run where id = %s", (run_id,))["request"]
        began = spend.started(conn)
        try:
            b = studio_run.build_row(conn, tenant, req["build"])
            s = sheet.step_of(conn, tenant, req["step"])
            result, status, why = do(conn, tenant, b, s, req), "ok", None
        except Exception as e:  # the run says why; the request that started it has already answered
            conn.rollback()
            result, status, why = {"why": studio_run.WHY[_cause(e)]}, "error", str(e)[:2000]
        _finish(conn, run_id, status, result, why, spend.spent(conn, began))


_PLACED = """
select o.code, o.title, o.unit, o.unit_code, o.unit_ord from learning_objective o
where o.tenant_id = %(t)s and o.band = %(grade)s and o.subject_code = %(subject)s and not o.retired
  and o.unit_code is not null
order by o.unit_code, o.unit_ord, o.code limit %(n)s"""


def _lessons_for(
    conn: db.Conn, t: db.Id, grade: str, code: str, n: int, sk: dict[str, Any] | None = None
) -> list[lessons.Target]:
    """The first `n` objectives of subject `code` and `grade` placed in a unit, with or without a lesson, and the inputs a
    lesson for each would be asked with: what a dry run of a draft sheet writes for (#1395), keeping nothing."""
    sk = sk or lessons.skill()
    subject = db.one(conn, "select code, name from subject where tenant_id = %s and code = %s", (t, code))
    return [
        lessons.Target(
            o["code"], o["unit_code"], o["unit_ord"], lessons.facts(conn, t, grade, subject, o, sk)
        )
        for o in conn.execute(_PLACED, {"t": t, "grade": grade, "subject": code, "n": n}).fetchall()
    ]


def _ask(conn: db.Conn, s: dict[str, Any], req: dict[str, Any]) -> machines.Ask:
    """The model, asked with the core and sheet version `req` names, held to the run's ceiling."""
    ask = machines.model_ask(conn, s["core_version"], None, req["subject"], int(req["version"]))
    sk = sheet.skill_of(s)
    if sk is None:
        return ask
    return spend.capped(ask, conn, {sk["name"]: sk}, float(req["ceiling_inr"]), spend.started(conn))


def _try(conn: db.Conn, tenant: db.Id, b: dict[str, Any], s: dict[str, Any], req: dict[str, Any]) -> dict:
    """What the draft writes for 3 of the build's items; nothing is kept but this run's row."""
    outputs: list[dict[str, Any]] = []
    if s["writer"] == "lessons":
        sk, ask = sheet.skill_of(s), _ask(conn, s, req)
        for target in _lessons_for(conn, tenant, b["grade"], b["subject_code"], sheet.TRIES, sk):
            got = machines.write(sk, target.inputs, ask, about=target.code)  # type: ignore[arg-type]
            o = got.output or {}
            outputs.append({"about": target.code, "ok": got.status == "ok", "words": o.get("title") or "",
                            "more": o.get("outcome") or "", "faults": got.faults})  # fmt: skip
    elif s["writer"] == "objectives":
        sk, ask = sheet.skill_of(s), _ask(conn, s, req)
        assert sk is not None
        todo = studio_objectives.jobs(conn, tenant, b, sk)[: sheet.TRIES]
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
    else:  # step 4: 3 of the build's statements, each held against every objective of the grade
        los = sm.objectives(conn, tenant)
        try:
            found, _ = sm.todo(conn, tenant, b["source_ref"], b["grade"], los)
        except ValueError as e:
            raise Refused(409, str(e)) from e
        ask = sm.asker(conn, s["core_version"], None, req["subject"], int(req["version"]))
        for st in found[: sheet.TRIES]:
            a = sm.answer_or_refused(conn, st, los, ask, b["grade"])
            outputs.append({"about": st.code, "ok": not a.problems,
                            "words": ", ".join(f"{m.code} {m.relation}" for m in a.matches) or "no objective",
                            "more": a.reason, "faults": a.problems})  # fmt: skip
    return {"outputs": outputs}


def _score(conn: db.Conn, tenant: db.Id, b: dict[str, Any], s: dict[str, Any], req: dict[str, Any]) -> dict:
    """The skill's measures for the draft, and each bar it falls short of (none: it may go live)."""
    sk = sheet.skill_of(s)
    assert sk is not None
    goods = settings.config(conn, f"skill_goods.{sk['name']}") or {}
    scores = evals.evaluate(sk, _ask(conn, s, req), conn, sheet.SPLIT, goods)
    return {"scores": scores, "short": bars.short(scores, sheet.held(conn, sk)), "bars": sheet.held(conn, sk)}


def work_try(tenant: db.Id, run_id: str) -> None:
    _work(tenant, run_id, _try)


def work_score(tenant: db.Id, run_id: str) -> None:
    _work(tenant, run_id, _score)
