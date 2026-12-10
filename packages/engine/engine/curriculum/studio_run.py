"""Running a step of one curriculum from the Curriculum Studio (ADR 0211, #1393): price it by code, start it as a
`flow_run` worked in the background, pause it between items. The work is the same engine functions the `curriculum run`
workflow calls (step 4 `stmt_match`, step 5 `units`, step 6 `lessons`, step 8 `link_questions`); nothing here changes
what they do."""

from typing import Any, LiteralString

from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb

from engine.adapters import llm_budget
from engine.core import db, settings
from engine.curriculum import lessons, studio, studio_objectives, units
from engine.curriculum import link_questions as lq
from engine.curriculum.studio import Refused
from engine.skills import spend
from engine.w1_bank import stmt_match as sm

FLOW = "curriculum.studio"  # a step's run from the Studio: one flow_run, its request the build and the step
STALE_KEY = "curriculum.studio.stale_minutes"  # a threshold row: a running run with no heartbeat this long has stalled

# What a person reads when a run stops, by what stopped it; the raw error stays on the run's flow_run row only.
KEPT = "What it finished is kept."
WHY = {
    "model": f"The model could not be reached, so the run stopped. {KEPT}",
    "money": f"The campaign's money would run out, so the run stopped before its next call. {KEPT}",
    "stalled": f"The run stopped answering (its server may have restarted). {KEPT} Resume goes on with the rest.",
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


def _runs(conn: db.Conn, tenant: db.Id, build_id: str | None = None) -> dict[tuple[str, str], dict[str, Any]]:
    """Each step's latest Studio run, of one build or every build, by (build, step), or none: its state (running, paused,
    done, error, stalled) and how many items it did. One query, not one per step."""
    out: dict[tuple[str, str], dict[str, Any]] = {}
    for r in conn.execute(
        "select distinct on (build, step) id, status, result, request ->> 'build' as build, request ->> 'step' as step,"
        " updated_at < now() - make_interval(mins => %(m)s) as quiet from flow_run where tenant_id = %(t)s and flow = %(f)s"
        " and (%(b)s::text is null or request ->> 'build' = %(b)s) order by build, step, started_at desc, created_at desc",
        {"m": stale_minutes(conn), "t": tenant, "f": FLOW, "b": build_id},
    ):
        state = "paused" if r["result"].get("paused") else {"ok": "done"}.get(r["status"], r["status"])
        state = "stalled" if state == "running" and r["quiet"] else state
        why = WHY["stalled"] if state == "stalled" else r["result"].get("why")
        out[(r["build"], r["step"])] = {"id": str(r["id"]), "state": state, "done": r["result"].get("done", 0), "why": why}  # fmt: skip
    return out


def stale_minutes(conn: db.Conn) -> int:
    return int(settings.required(conn, STALE_KEY))


def sweep(conn: db.Conn, tenant: db.Id, flow: str, key: str) -> None:
    """A run of `flow` holding `key` left running with no heartbeat past the threshold has stalled: it ends, and frees
    the key (S9). A step's run and a sheet's try or score (#1395) are swept alike."""
    conn.execute(
        "update flow_run set status = 'error', error = %s, finished_at = now(), idempotency_key = null"
        " where tenant_id = %s and flow = %s and idempotency_key = %s and status = 'running'"
        " and updated_at < now() - make_interval(mins => %s)",
        (
            f"stopped: no sign of life for {stale_minutes(conn)} minutes",
            tenant,
            flow,
            key,
            stale_minutes(conn),
        ),
    )


def progress(conn: db.Conn, tenant: db.Id, found: dict[str, Any]) -> dict[str, Any]:
    """The build as `studio.build` gives it, each step with its latest run and step 6 with its refused rows."""
    params = {"t": tenant, "subject": found["subject"], "grade": found["grade"]}
    runs = _runs(conn, tenant, found["id"])
    for s in found["steps"]:
        s["run"] = runs.get((found["id"], s["key"]))
        if s["key"] == "lessons":
            gaps = settings.every(conn, GAP_PREFIX, tenant)
            s["refused"] = [
                {**r, "why": str(gaps[GAP_PREFIX + r["lo"]])}
                for r in conn.execute(_WAITING, params).fetchall()
                if GAP_PREFIX + r["lo"] in gaps
            ]
    return found


def home(conn: db.Conn, tenant: db.Id, me: db.Id) -> dict[str, Any]:
    """The Studio's home: every build (`studio.builds`) with what its Studio runs cost, each step's latest run and the
    build's named signer (config `curriculum.signer.<subject>`, None where none is named); the school month's spend on
    Studio runs against each campaign the Studio's steps spend from (`llm.campaigns`); and `me`, the person and the
    roles they hold today, so the page says which waits are theirs."""
    every = studio.builds(conn, tenant)
    for b in every:
        named = settings.config(conn, f"curriculum.signer.{b['subject']}", tenant=tenant)
        b["signer"] = str(named) if named else None
    today = settings.school_today(conn, tenant)
    roles = [
        r["code"]
        for r in conn.execute(
            "select s.role_code as code from staff s where s.id = %(s)s and s.role_code is not null"
            " union select g.role_code from staff_role_grant g where g.staff_id = %(s)s and g.valid_from <= %(d)s"
            " and (g.valid_to is null or g.valid_to > %(d)s) order by 1",
            {"s": me, "d": today},
        )
    ]
    spent = {
        r["build"]: float(r["inr"])
        for r in conn.execute(
            "select request ->> 'build' as build, coalesce(sum(cost_inr), 0) as inr from flow_run"
            " where tenant_id = %s and flow = %s group by 1",
            (tenant, FLOW),
        )
    }
    runs = _runs(conn, tenant)
    for b in every:
        b["spent_inr"] = spent.get(b["id"], 0.0)
        for s in b["steps"]:
            s["run"] = runs.get((b["id"], s["key"]))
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
        if {p for ps in PURPOSES.values() for p in ps} & set(c["purposes"]):
            got = llm_budget.status(conn, db.tenant_slug(), c["purposes"][0], None) or {"spent_usd": 0.0}
            rate = c["inr_per_usd"]
            caps.append(
                {
                    "campaign": name,
                    "cap_inr": c["cap_usd"] * rate,
                    "spent_inr": round(got["spent_usd"] * rate, 2),
                }
            )
    return {
        "builds": every,
        "spend": {"month_inr": month, "caps": caps},
        "me": {"id": str(me), "roles": roles},
    }


def build_row(conn: db.Conn, tenant: db.Id, build_id: str) -> dict[str, Any]:
    found = conn.execute(
        "select id, subject_code, grade, source_kind, source_ref, strands from curriculum_build where tenant_id = %s"
        " and id::text = %s",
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
    return sum(len(u.los) for u in units.plan(conn, tenant, b["grade"], b["subject_code"]).units), 0.0, 0.0


def _price_objectives(
    conn: db.Conn, tenant: db.Id, b: dict[str, Any], only: list[str]
) -> tuple[int, float, float]:
    _whole("Step 3", only)
    return studio_objectives.price(conn, tenant, b)


def link_work(
    conn: db.Conn, tenant: db.Id, b: dict[str, Any], only: list[str]
) -> tuple[list[sm.Objective], list[sm.Statement]]:
    """Step 4's work: the source's statements at the grade's level with no link yet (or only those named, each one of
    them), each held against every objective of the grade (`stmt-match --band`); in a build with strands chosen, only
    the grade's objectives of those strands (#1398: a subject's whole grade can be over `stmt.full_list_max`). With no
    strand chosen the list is the grade's, as `stmt-match --band` lists it."""
    los = studio_objectives.narrow(conn, tenant, b, sm.objectives(conn, tenant))
    try:
        found, askable = sm.todo(conn, tenant, b["source_ref"], b["grade"], los)
    except ValueError as e:  # the grade has no level, or more objectives than one list may hold
        raise Refused(409, studio_objectives.too_many(str(e))) from e
    if strange := set(only) - {s.code for s in found}:
        raise Refused(
            400, f"{', '.join(sorted(strange))}: not a statement of this curriculum waiting for a link."
        )
    return los, [s for s in askable if not only or s.code in only]


def _price_link(conn: db.Conn, tenant: db.Id, b: dict[str, Any], only: list[str]) -> tuple[int, float, float]:
    """A call a statement, at what a call has cost so far; nothing yet paid for prices at nothing (the adapter still
    stops at the cap before every call)."""
    n = len(link_work(conn, tenant, b, only)[1])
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
PRICES = {
    "objectives": _price_objectives,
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
    b = build_row(conn, tenant, build_id)
    if step not in PRICES:
        raise Refused(400, f"Step {step} is not run from the Studio.")
    try:
        items, rupees, worst = PRICES[step](conn, tenant, b, only or [])
    except lessons.NotInScope as e:
        raise Refused(409, str(e)) from e
    return {"step": step, "items": items, "rupees": rupees, "worst_rupees": worst}


# The purposes a step's calls spend from: its campaign's cap is checked against its worst case before it starts.
PURPOSES = {
    "objectives": [f"skill.{studio_objectives.SKILL}", f"skill.{studio_objectives.SKILL}.validate"],
    "link": [sm.PURPOSE],
    "lessons": ["skill.lesson", "skill.lesson.validate"],
    "questions": ["skill.question-objective", "skill.question-objective.validate"],
}


def caps(conn: db.Conn, worst: dict[str, float]) -> list[dict[str, Any]]:
    """Each campaign the steps in `worst` (a step's key → its worst case in rupees) spend from, once, with the worst
    cases of all its steps added up: {campaign, cap_inr, spent_inr, worst_inr, purpose}. A step two of whose purposes
    share one campaign counts once there. The cap is what the campaign may spend (its cap less its margin)."""
    out: dict[str, dict[str, Any]] = {}
    for step, rupees in worst.items():
        counted: set[str] = set()
        for purpose in PURPOSES.get(step, []):
            c = _campaign_of(conn, purpose)
            if c is None or c["name"] in counted:
                continue
            counted.add(c["name"])
            got = llm_budget.status(conn, db.tenant_slug(), purpose, None)
            if got is None:  # no campaign spends on the purpose after all: no cap to keep
                continue
            row = out.setdefault(
                c["name"],
                {
                    "campaign": c["name"],
                    "purpose": purpose,
                    "cap_inr": got["limit_usd"] * c["inr_per_usd"],
                    "spent_inr": round(got["spent_usd"] * c["inr_per_usd"], 2),
                    "worst_inr": 0.0,
                },
            )
            row["worst_inr"] += rupees
    return list(out.values())


def _campaign_of(conn: db.Conn, purpose: str) -> dict[str, Any] | None:
    """The campaign that spends on `purpose`, with its name, or None."""
    return next(
        ({**c, "name": n} for n, c in llm_budget.campaigns(conn).items() if purpose in c["purposes"]), None
    )


def within_caps(conn: db.Conn, worst: dict[str, float]) -> list[dict[str, Any]]:
    """Refused (402) when a campaign cannot be counted, or when the worst cases of every step in `worst` that spends
    from one campaign, added up, would take it past its cap. Returns the campaigns as `caps` gives them."""
    every = caps(conn, worst)
    for c in every:
        try:
            llm_budget.check(conn, db.tenant_slug(), c["purpose"])
        except llm_budget.Refused as e:
            raise Refused(402, str(e)) from e
        if c["spent_inr"] + c["worst_inr"] > c["cap_inr"]:
            raise Refused(
                402,
                f"This could cost up to ₹{c['worst_inr']:.0f}, which would take campaign {c['campaign']} past its cap"
                f" (₹{c['spent_inr']:.0f} spent of ₹{c['cap_inr']:.0f}).",
            )
    return every


def start(
    tenant: db.Id,
    build_id: str,
    step: str,
    by: db.Id,
    only: list[str] | None = None,
    then: list[str] | None = None,
) -> str:
    """One run of `step` for the build, kept as a `flow_run` and committed before the work begins (the page watches it).
    Returns the run's id; `work` does it. `then`: the steps `work` starts after it, in order, each its own run (#1397:
    a new curriculum runs steps 3 to 5 and stops at gate 1)."""
    with db.connect() as conn:
        run = start_in(conn, tenant, build_id, step, by, only, then)
        conn.commit()
    return run


def start_in(
    conn: db.Conn,
    tenant: db.Id,
    build_id: str,
    step: str,
    by: db.Id,
    only: list[str] | None = None,
    then: list[str] | None = None,
) -> str:
    """`start`'s work in the caller's transaction, which commits it: Start a curriculum writes the build and its first
    run in one (#1397), so a refused run leaves no build behind."""
    b = build_row(conn, tenant, build_id)
    within_caps(conn, {step: estimate(conn, tenant, build_id, step, only)["worst_rupees"]})
    # the version the run asks with: what the fix log names as the maker of what it makes (S5)
    prompt = studio.version_label(studio.prompt_of(conn, tenant, step, b["subject_code"]))
    sweep(conn, tenant, FLOW, f"{build_id}:{step}")
    request = {
        "build": build_id,
        "step": step,
        "by": str(by),
        "only": only or [],
        "prompt": prompt,
        "then": then or [],
    }
    try:
        with conn.transaction():  # one run per build and step at a time: the key is held while it runs
            run = db.one(
                conn,
                "insert into flow_run (tenant_id, flow, trigger, request, idempotency_key)"
                " values (%s, %s, %s, %s, %s) returning id",
                (tenant, FLOW, f"studio:{by}", Jsonb(request), f"{build_id}:{step}"),
            )["id"]
    except UniqueViolation as e:
        raise Refused(409, "This step is already running for this curriculum.") from e
    return str(run)


def pause(conn: db.Conn, tenant: db.Id, run_id: str) -> None:
    """Mark a running run paused; it stops before its next item. Refused for a run that is not running."""
    if not conn.execute(
        "update flow_run set result = result || '{\"paused\": true}', updated_at = now() where tenant_id = %s"
        " and flow = %s and id::text = %s and status = 'running'",
        (tenant, FLOW, run_id),
    ).rowcount:
        raise Refused(409, "That run is not running.")
