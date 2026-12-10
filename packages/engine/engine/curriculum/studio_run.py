"""Running a step of one curriculum from the Curriculum Studio (ADR 0211, #1393): price it by code, start it as a
`flow_run` worked in the background, pause it between items. The work is the same engine functions the `curriculum run`
workflow calls (step 4 `stmt_match`, step 5 `units`, step 6 `lessons`, step 8 `link_questions`); nothing here changes
what they do."""

import uuid
from typing import Any, LiteralString

from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb

from engine.adapters import llm, llm_budget
from engine.core import db, settings
from engine.curriculum import lessons, studio, units
from engine.curriculum import link_questions as lq
from engine.curriculum.studio import Refused
from engine.skills import machines, spend
from engine.w1_bank import stmt_match as sm

FLOW = "curriculum.studio"  # a step's run from the Studio: one flow_run, its request the build and the step
STALE_KEY = "curriculum.studio.stale_minutes"  # a threshold row: a running run with no heartbeat this long has stalled

# What a person reads when a run stops, by what stopped it; the raw error stays on the run's flow_run row only.
KEPT = "What it finished is kept."
_WHY = {
    "model": f"The model could not be reached, so the run stopped. {KEPT}",
    "money": f"The campaign's money would run out, so the run stopped before its next call. {KEPT}",
    "stalled": f"The run stopped answering (its server may have restarted). {KEPT} Resume carries on with the rest.",
    "other": f"Something went wrong, so the run stopped. {KEPT} Ask the school's developer if it happens again.",
}

# Step 6's refused rows: the build's objectives with no lesson whose last try the checker refused (`lessons.make` keeps why
# in config `curriculum.gap.lesson.<objective>`, read through `settings`). Parameters as _OUTPUT's.
GAP_PREFIX = "curriculum.gap.lesson."
_WAITING: LiteralString = (
    "select lo.code as lo, lo.title as wording from learning_objective lo"
    " where lo.tenant_id = %(t)s and lo.subject_code = %(subject)s and lo.band = %(grade)s and not lo.retired"
    " and not exists (select 1 from lesson l where l.tenant_id = lo.tenant_id and l.lo_code = lo.code"
    " and l.status <> 'retired') order by lo.unit_ord nulls last, lo.code"
)


def _run(conn: db.Conn, tenant: db.Id, build_id: str, step: str) -> dict[str, Any] | None:
    """The step's latest run from the Studio, or None: its state (running, paused, done, error) and how many items it did."""
    r = conn.execute(
        "select id, status, result, updated_at < now() - make_interval(mins => %s) as quiet from flow_run"
        " where tenant_id = %s and flow = %s and request ->> 'build' = %s and request ->> 'step' = %s"
        " order by started_at desc, created_at desc limit 1",
        (_stale_minutes(conn), tenant, FLOW, build_id, step),
    ).fetchone()
    if r is None:
        return None
    state = "paused" if r["result"].get("paused") else {"ok": "done"}.get(r["status"], r["status"])
    if state == "running" and r["quiet"]:
        state = "stalled"
    why = _WHY["stalled"] if state == "stalled" else r["result"].get("why")
    return {"id": str(r["id"]), "state": state, "done": r["result"].get("done", 0), "why": why}


def _stale_minutes(conn: db.Conn) -> int:
    return int(settings.required(conn, STALE_KEY))


def progress(conn: db.Conn, tenant: db.Id, found: dict[str, Any]) -> dict[str, Any]:
    """The build as `studio.build` gives it, each step with its latest run and step 6 with its refused rows."""
    params = {"t": tenant, "subject": found["subject"], "grade": found["grade"]}
    for s in found["steps"]:
        s["run"] = _run(conn, tenant, found["id"], s["key"])
        if s["key"] == "lessons":
            gaps = settings.every(conn, GAP_PREFIX, tenant)
            s["refused"] = [
                {**r, "why": str(gaps[GAP_PREFIX + r["lo"]])}
                for r in conn.execute(_WAITING, params).fetchall()
                if GAP_PREFIX + r["lo"] in gaps
            ]
    return found


def home(conn: db.Conn, tenant: db.Id) -> dict[str, Any]:
    """The Studio's home: every build (`studio.builds`) with what its Studio runs cost and each step's latest run, and
    the school month's spend on Studio runs against each campaign the Studio's steps spend from (`llm.campaigns`)."""
    every = studio.builds(conn, tenant)
    spent = {
        r["build"]: float(r["inr"])
        for r in conn.execute(
            "select request ->> 'build' as build, coalesce(sum(cost_inr), 0) as inr from flow_run"
            " where tenant_id = %s and flow = %s group by 1",
            (tenant, FLOW),
        )
    }
    for b in every:
        b["spent_inr"] = spent.get(b["id"], 0.0)
        for s in b["steps"]:
            s["run"] = _run(conn, tenant, b["id"], s["key"])
    zone = settings.time_zone(conn, tenant)
    month = float(
        db.one(
            conn,
            "select coalesce(sum(cost_inr), 0) as inr from flow_run where tenant_id = %s and flow = %s"
            " and started_at >= date_trunc('month', now() at time zone %s) at time zone %s",
            (tenant, FLOW, zone, zone),
        )["inr"]
    )
    caps = []
    for name, c in llm_budget.campaigns(conn).items():
        if {p for ps in _PURPOSES.values() for p in ps} & set(c["purposes"]):
            got = llm_budget.status(conn, db.tenant_slug(), c["purposes"][0], None) or {"spent_usd": 0.0}
            rate = c["inr_per_usd"]
            caps.append(
                {
                    "campaign": name,
                    "cap_inr": c["cap_usd"] * rate,
                    "spent_inr": round(got["spent_usd"] * rate, 2),
                }
            )
    return {"builds": every, "spend": {"month_inr": month, "caps": caps}}


def _build(conn: db.Conn, tenant: db.Id, build_id: str) -> dict[str, Any]:
    found = conn.execute(
        "select id, subject_code, grade, source_ref from curriculum_build where tenant_id = %s and id::text = %s",
        (tenant, build_id),
    ).fetchone()
    if found is None:
        raise Refused(404, "The school has no such curriculum.")
    return found


def _price_lessons(
    conn: db.Conn, tenant: db.Id, b: dict[str, Any], only: list[str]
) -> tuple[int, float, float]:
    ours = {
        r["code"]
        for r in conn.execute(
            "select code from learning_objective where tenant_id = %s and subject_code = %s and band = %s"
            " and not retired and code = any(%s)",
            (tenant, b["subject_code"], b["grade"], only),
        )
    }
    if strange := set(only) - ours:
        raise Refused(400, f"{', '.join(sorted(strange))}: not an objective of this curriculum.")
    es = [lessons.estimate(conn, tenant, b["grade"], lo=lo) for lo in only] or [
        lessons.estimate(conn, tenant, b["grade"])
    ]
    return sum(e.lessons for e in es), sum(e.rupees for e in es), sum(e.worst_rupees for e in es)


def _whole(step: str, only: list[str]) -> None:
    """Refused (400) when rows are named for a step that does the whole grade at once."""
    if only:
        raise Refused(400, f"{step} does every row of the grade at once; it cannot run on chosen rows.")


def _price_units(
    conn: db.Conn, tenant: db.Id, b: dict[str, Any], only: list[str]
) -> tuple[int, float, float]:
    _whole("Step 5", only)
    return sum(len(u.los) for u in units.plan(conn, tenant, b["grade"]).units), 0.0, 0.0


def _statements(
    conn: db.Conn, tenant: db.Id, b: dict[str, Any], only: list[str]
) -> tuple[list[sm.Objective], list[sm.Statement]]:
    """Step 4's work: the source's statements at the grade's level with no link yet (or only those named, each one of
    them), each held against every objective of the grade (`stmt-match --band`)."""
    los = sm.objectives(conn, tenant)
    try:
        found, askable = sm.todo(conn, tenant, b["source_ref"], b["grade"], los)
    except ValueError as e:  # the grade has no level, or more objectives than one list may hold
        raise Refused(409, str(e)) from e
    if strange := set(only) - {s.code for s in found}:
        raise Refused(
            400, f"{', '.join(sorted(strange))}: not a statement of this curriculum waiting for a link."
        )
    return los, [s for s in askable if not only or s.code in only]


def _price_link(conn: db.Conn, tenant: db.Id, b: dict[str, Any], only: list[str]) -> tuple[int, float, float]:
    """A call a statement, at what a call has cost so far; nothing yet paid for prices at nothing (the adapter still
    stops at the cap before every call)."""
    n = len(_statements(conn, tenant, b, only)[1])
    paid = sm.each_inr(conn)
    if paid:
        each = paid[0]
    else:  # nothing paid for yet: a call priced by tokens of its prompt's words, as a lesson's is (`spend.price`)
        p = studio.prompt_of(conn, tenant, "link", b["subject_code"])
        if p is None:
            raise Refused(409, "Step 4 has no prompt yet, so it cannot be priced or run.")
        each = spend.price(conn, {"writer_model": p["model"], "standard": p["text"]}, validator=False)
    return n, n * each, n * each


def _price_questions(
    conn: db.Conn, tenant: db.Id, b: dict[str, Any], only: list[str]
) -> tuple[int, float, float]:
    _whole("Step 8", only)
    e = lq.estimate(conn, tenant, b["grade"])
    return e.kinds, e.rupees, e.worst_rupees


# Each runnable step's price by code: (items, rupees for one try each, the worst case with the retries)
_PRICES = {
    "link": _price_link,
    "units": _price_units,
    "lessons": _price_lessons,
    "questions": _price_questions,
}


def estimate(
    conn: db.Conn, tenant: db.Id, build_id: str, step: str, only: list[str] | None = None
) -> dict[str, Any]:
    """What running `step` of the build would do and cost, by code: no call, no row written. `only`: just those rows
    (objectives, for step 6's refused rows). Refused for a step the Studio does not run (a gate, a person's step) and
    for a grade outside the school's curriculum scope."""
    b = _build(conn, tenant, build_id)
    if step not in _PRICES:
        raise Refused(400, f"Step {step} is not run from the Studio.")
    try:
        items, rupees, worst = _PRICES[step](conn, tenant, b, only or [])
    except lessons.NotInScope as e:
        raise Refused(409, str(e)) from e
    return {"step": step, "items": items, "rupees": rupees, "worst_rupees": worst}


# The purposes a step's calls spend from: its campaign's cap is checked against its worst case before it starts.
_PURPOSES = {
    "link": [sm.PURPOSE],
    "lessons": ["skill.lesson", "skill.lesson.validate"],
    "questions": ["skill.question-objective", "skill.question-objective.validate"],
}


def _within_cap(conn: db.Conn, step: str, worst_rupees: float) -> None:
    """Refused (402) when the step's campaign cannot be counted or its worst case would take it past the cap."""
    for purpose in _PURPOSES.get(step, []):
        c = llm_budget.campaign_for(conn, purpose)
        if c is None:
            continue
        try:
            llm_budget.check(conn, db.tenant_slug(), purpose)
        except llm_budget.Refused as e:
            raise Refused(402, str(e)) from e
        got = llm_budget.status(conn, db.tenant_slug(), purpose, None)
        if got is None:  # no campaign spends on the purpose after all: no cap to keep
            continue
        if got["spent_usd"] + worst_rupees / c["inr_per_usd"] > got["limit_usd"]:
            raise Refused(
                402,
                f"This could cost up to ₹{worst_rupees:.0f}, which would take campaign {got['campaign']} past its cap"
                f" (${got['spent_usd']:.2f} spent of ${got['limit_usd']:.2f}).",
            )


def start(tenant: db.Id, build_id: str, step: str, by: db.Id, only: list[str] | None = None) -> str:
    """One run of `step` for the build, kept as a `flow_run` and committed before the work begins (the page watches it).
    Returns the run's id; `work` does it."""
    with db.connect() as conn:
        b = _build(conn, tenant, build_id)
        _within_cap(conn, step, estimate(conn, tenant, build_id, step, only)["worst_rupees"])
        # the version the run asks with: what the fix log names as the maker of what it makes (S5)
        prompt = studio.version_label(studio.prompt_of(conn, tenant, step, b["subject_code"]))
        # a run left running with no heartbeat past the threshold has stalled: it ends, and frees the step (S9)
        conn.execute(
            "update flow_run set status = 'error', error = %s, finished_at = now(), idempotency_key = null"
            " where tenant_id = %s and flow = %s and idempotency_key = %s and status = 'running'"
            " and updated_at < now() - make_interval(mins => %s)",
            (
                f"stopped: no sign of life for {_stale_minutes(conn)} minutes",
                tenant,
                FLOW,
                f"{build_id}:{step}",
                _stale_minutes(conn),
            ),
        )
        try:
            with conn.transaction():  # one run per build and step at a time: the key is held while it runs
                run = db.one(
                    conn,
                    "insert into flow_run (tenant_id, flow, trigger, request, idempotency_key)"
                    " values (%s, %s, %s, %s, %s) returning id",
                    (
                        tenant,
                        FLOW,
                        f"studio:{by}",
                        Jsonb(
                            {
                                "build": build_id,
                                "step": step,
                                "by": str(by),
                                "only": only or [],
                                "prompt": prompt,
                            }
                        ),
                        f"{build_id}:{step}",
                    ),
                )["id"]
        except UniqueViolation as e:
            raise Refused(409, "This step is already running for this curriculum.") from e
        conn.commit()
    return str(run)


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


def pause(conn: db.Conn, tenant: db.Id, run_id: str) -> None:
    """Mark a running run paused; it stops before its next item. Refused for a run that is not running."""
    if not conn.execute(
        "update flow_run set result = result || '{\"paused\": true}', updated_at = now() where tenant_id = %s"
        " and flow = %s and id::text = %s and status = 'running'",
        (tenant, FLOW, run_id),
    ).rowcount:
        raise Refused(409, "That run is not running.")


def _units(conn: db.Conn, tenant: db.Id, b: dict[str, Any], run_id: str, only: list[str]) -> int:
    """Step 5, code: each unplaced objective of the grade into its unit. One item: the whole plan."""
    plan = units.plan(conn, tenant, b["grade"])
    units.apply(conn, tenant, plan, by=f"studio run {run_id}")
    return sum(len(u.los) for u in plan.units)


def _lessons(conn: db.Conn, tenant: db.Id, b: dict[str, Any], run_id: str, only: list[str]) -> int:
    """Step 6: a lesson for each objective waiting for one (or only those named), an objective at a time, each kept
    as it is made."""
    ask, done = machines.model_ask(conn), 0
    for lo in only or [t.code for t in lessons.plan(conn, tenant, b["grade"])[0]]:
        if _paused(conn, run_id):
            break
        lessons.make(conn, tenant, b["grade"], ask, lo=lo)
        conn.commit()
        done += 1
    return done


def _link(conn: db.Conn, tenant: db.Id, b: dict[str, Any], run_id: str, only: list[str]) -> int:
    """Step 4: each statement asked and its matches kept as the machine's links of this run, a statement at a time."""
    los, askable = _statements(conn, tenant, b, only)
    ask, done = sm.asker(conn, None, None), 0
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
    base, asked = machines.model_ask(conn), []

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


_STEPS = {"link": _link, "units": _units, "lessons": _lessons, "questions": _questions}


def _calls_cost(conn: db.Conn, step: str) -> float:
    """Rupees the calls of `step`'s purposes have cost in all (each call's own flow_run row, as the adapter keeps it)."""
    return float(
        db.one(
            conn,
            "select coalesce(sum(cost_inr), 0) as inr from flow_run where flow = any(%s)",
            (_PURPOSES.get(step, []),),
        )["inr"]
    )


def _cause(e: Exception) -> str:
    """What stopped a run, as a key of `_WHY`."""
    if isinstance(e, llm_budget.Refused | spend.SpendStop):
        return "money"
    return "model" if isinstance(e, llm.LLMError) else "other"


def work(tenant: db.Id, run_id: str) -> None:
    """The run's work, in the background: the step's engine function, then the run's end and what it did. A failure
    ends the run in error with why, keeping the items already finished, and frees the step to start again."""
    with db.connect() as conn:
        req = db.one(conn, "select request from flow_run where id = %s", (run_id,))["request"]
        began = _calls_cost(conn, req["step"])
        said: dict[str, Any] = {}
        try:
            b = _build(conn, tenant, req["build"])
            done, status, why = (
                _STEPS[req["step"]](conn, tenant, b, run_id, req.get("only") or []),
                "ok",
                None,
            )
        except Exception as e:  # the run says why; the request that started it has already answered
            conn.rollback()
            done, status, why = None, "error", str(e)[:2000]
            said = {"why": _WHY[_cause(e)]}
        # what the run's calls cost: what its step's purposes cost now less what they had cost when it began
        conn.execute(
            "update flow_run set status = %s, error = %s, finished_at = now(), updated_at = now(),"
            " result = result || %s, idempotency_key = null, cost_inr = %s where id = %s",
            (
                status,
                why,
                Jsonb({"done": done} if status == "ok" else said),
                _calls_cost(conn, req["step"]) - began,
                run_id,
            ),
        )
        conn.commit()
