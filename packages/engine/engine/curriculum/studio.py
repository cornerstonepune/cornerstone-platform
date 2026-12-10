"""The Curriculum Studio's engine (ADR 0211): the builds a school has, each with its chain of steps and gates (the rows of
`curriculum_step`, ADR 0195 order) and, per step, what it made. Pages and the `curriculum run` workflow read and write
through here.

A step's output is the rows of its `output_table` that belong to the build, read from the existing tables, never copied:
the framework's statements at the grade's levels (`stmt.band_level`, every level when the grade has none), the
objectives of the subject and grade, their links to the framework, the units of the subject and grade, their lessons and
the question links of the objectives. A gate counts the rows of its table that were signed. A step with no table counts
nothing (None)."""

from typing import Any, LiteralString

from engine.core import db, prompt_sheet, settings

# Each output table's rows for one build: (key, machine-made, status, pre-educator, maker: the version that made it, None
# where the table keeps none, made_at: when it was written). Parameters: tenant, subject, grade, source, levels (None = every level).
_LOS: LiteralString = (
    "select code from learning_objective where tenant_id = %(t)s and subject_code = %(subject)s and band = %(grade)s"
    " and not retired"
)
_UNITS: LiteralString = "select code from curriculum_unit where tenant_id = %(t)s and subject_code = %(subject)s and grade = %(grade)s"
_OUTPUT: dict[str, LiteralString] = {
    "framework_statement": "select code as key, false as machine, null as status, false as pre_educator, null as maker,"
    " created_at as made_at from framework_statement where tenant_id = %(t)s and framework_code = %(source)s"
    " and (%(levels)s::text[] is null or level_code = any (%(levels)s::text[]))",
    "learning_objective": "select code as key, source = 'machine' as machine, null as status, false as pre_educator,"
    " null as maker, created_at as made_at"
    " from learning_objective where tenant_id = %(t)s and subject_code = %(subject)s and band = %(grade)s"
    " and not retired",
    # a link a Studio run made names the run (`proposal_id`), which keeps the prompt version it asked with
    "objective_statement": "select os.lo_code || '/' || os.framework_code || '/' || os.statement_code as key,"
    " os.source = 'machine' as machine, null as status, false as pre_educator, f.request ->> 'prompt' as maker,"
    " os.created_at as made_at from objective_statement os left join flow_run f on f.id = os.proposal_id and f.flow = 'curriculum.studio'"
    " where os.tenant_id = %(t)s and os.framework_code = %(source)s and os.lo_code in (" + _LOS + ")",
    "curriculum_unit": "select code as key, true as machine, status, false as pre_educator, made_by as maker,"
    " created_at as made_at from curriculum_unit"
    " where tenant_id = %(t)s and subject_code = %(subject)s and grade = %(grade)s",
    "lesson": "select code as key, true as machine, status, pre_educator, made_by as maker, created_at as made_at"
    " from lesson"
    " where tenant_id = %(t)s and unit_code in (" + _UNITS + ")",
    "question_objective": "select id::text as key, true as machine, status, false as pre_educator, made_by as maker,"
    " created_at as made_at from question_objective where tenant_id = %(t)s and status <> 'retired' and lo_code in ("
    + _LOS
    + ")",
}
SIGNED = ("signed", "live")


def made_rows(
    conn: db.Conn, tenant: db.Id, table: str, build: dict, band_level: dict | None = None
) -> list[dict[str, Any]]:
    """The build's rows of output table `table` (`_OUTPUT`): key, machine, status, pre_educator, maker, made_at.
    `band_level`: config `stmt.band_level` when the caller has read it already."""
    known = (
        band_level
        if band_level is not None
        else settings.config(conn, "stmt.band_level", {}, tenant=tenant) or {}
    )
    levels = known.get(build["grade"])
    params = {
        "t": tenant,
        "subject": build["subject_code"],
        "grade": build["grade"],
        "source": build["source_ref"],
        "levels": levels,
    }
    return conn.execute(_OUTPUT[table], params).fetchall()


def _made(conn: db.Conn, tenant: db.Id, step: dict, build: dict, band_level: dict) -> dict[str, Any]:
    table = step["output_table"]
    if table not in _OUTPUT:
        return {"count": None}
    found = made_rows(conn, tenant, table, build, band_level)
    if step["kind"] == "gate":
        return {"count": sum(r["status"] in SIGNED for r in found)}
    out: dict[str, Any] = {"count": len(found)}
    if (
        step["kind"] == "ai"
    ):  # only a model's work is kept or fixed as is; code and a person's step show counts
        out.update(_accuracy(conn, tenant, step, build, found))
    if any(r["status"] for r in found):
        by_status: dict[str, int] = {}
        for r in found:
            by_status[r["status"]] = by_status.get(r["status"], 0) + 1
        out["by_status"] = by_status
    if table == "lesson":
        out["pre_educator"] = sum(r["pre_educator"] for r in found)
    return out


def _accuracy(conn: db.Conn, tenant: db.Id, step: dict, build: dict, found: list) -> dict[str, Any]:
    """An AI step's "AI kept as is": its machine rows no person fixed, over its machine rows; and the same for each
    prompt version that made them (a row's own maker, else the version its fix names; None when neither is known)."""
    machine = {r["key"]: r["maker"] for r in found if r["machine"]}
    fixed: dict[str, str | None] = {}
    for r in conn.execute(
        "select target_key, prompt_version from curriculum_fix where tenant_id = %s and build_id = %s"
        " and step_key = %s and target_table = %s and coalesce(before, 'null') <> 'null'"
        " and before is distinct from after order by at",
        (tenant, build["id"], step["key"], step["output_table"]),
    ):
        fixed.setdefault(r["target_key"], r["prompt_version"])
    # a machine row a person removed is gone from the table but still counts as made: the machine made it wrong
    made = {**fixed, **machine}
    by_version: dict[str | None, list[int]] = {}
    for key, version in made.items():
        tally = by_version.setdefault(version, [0, 0])
        tally[0] += 1
        tally[1] += key not in fixed
    return {
        "accuracy": sum(k for _, k in by_version.values()) / len(made) if made else None,
        "by_version": [
            {"version": v, "made": m, "kept": k, "accuracy": k / m}
            for v, (m, k) in sorted(by_version.items(), key=lambda x: (x[0] is None, x[0] or ""))
        ],
    }


def builds(conn: db.Conn, tenant: db.Id) -> list[dict[str, Any]]:
    """Every build of the school, by subject then grade, each with its chain in order and what each step made."""
    steps = conn.execute(
        "select key, ord, name, kind, prompt_purpose, output_table from curriculum_step where tenant_id = %s order by ord",
        (tenant,),
    ).fetchall()
    band_level = settings.config(conn, "stmt.band_level", {}, tenant=tenant) or {}  # once, not once per step
    out = []
    for b in conn.execute(
        "select id, subject_code, grade, source_kind, source_ref, strands, started_at from curriculum_build"
        " where tenant_id = %s order by subject_code, grade, started_at",
        (tenant,),
    ).fetchall():
        out.append(
            {
                "id": str(b["id"]),
                "subject": b["subject_code"],
                "grade": b["grade"],
                "source_kind": b["source_kind"],
                "source_ref": b["source_ref"],
                "strands": list(b["strands"]),
                "started_at": b["started_at"].isoformat(),
                "steps": [
                    {
                        "key": s["key"],
                        "ord": s["ord"],
                        "name": s["name"],
                        "kind": s["kind"],
                        **_made(conn, tenant, s, b, band_level),
                    }
                    for s in steps
                ],
            }
        )
    return out


# The names educators taught objective `lo` by: the skill sets (`skill` rows: a skill-set code is a skill's code, and a
# legacy question's kind is its rung's skill, ADR 0201) whose kinds of question lead to it (`question_objective`), and,
# where no kind is linked yet, those of its grade that sit over the registry skills the objective itself links to
# (`learning_objective_skill` -> `skill.registry_codes`, as /setup/curriculum reads an objective's skills). No table
# `skill_set` exists: retired.skill_set_version is history only.
OLD_NAMES: LiteralString = (
    " left join lateral (select array_agg(distinct s.name order by s.name) as names from skill s"
    "  where s.tenant_id = lo.tenant_id and (s.code in (select q.skill_set_code from question_objective q"
    "   where q.tenant_id = lo.tenant_id and q.lo_code = lo.code and q.status <> 'retired')"
    "  or s.grade = lo.band and s.registry_codes && array(select k.skill_code from learning_objective_skill k"
    "   where k.tenant_id = lo.tenant_id and k.lo_code = lo.code))) old on true"
)

# A step's answers, by its key: what it wrote, row by row. Parameters as _OUTPUT's.
_ANSWERS: dict[str, LiteralString] = {
    # the source's statements at the grade's levels (every level when the grade has none)
    "read": "select code, level_code as level, text from framework_statement where tenant_id = %(t)s"
    " and framework_code = %(source)s and (%(levels)s::text[] is null or level_code = any (%(levels)s::text[]))"
    " order by code",
    # the units of the subject and grade, in order, with where each stands
    "units": "select code, title, status, ord from curriculum_unit where tenant_id = %(t)s"
    " and subject_code = %(subject)s and grade = %(grade)s order by ord",
    # an objective beside the names educators taught it by (`OLD_NAMES`), read, never copied
    "objectives": "select lo.code, lo.title as wording, coalesce(old.names, '{}') as old_names"
    " from learning_objective lo"
    + OLD_NAMES
    + " where lo.tenant_id = %(t)s and lo.subject_code = %(subject)s"
    " and lo.band = %(grade)s and not lo.retired order by lo.ord nulls last, lo.code",
    # the lessons of the build's units, in unit then lesson order: a list only (editing a lesson is ticket 07)
    "lessons": "select l.code, l.lo_code as lo, l.title, l.engage_kind as opens_with, l.minutes, l.status,"
    " l.pre_educator from lesson l join curriculum_unit u on u.tenant_id = l.tenant_id and u.code = l.unit_code"
    " where l.tenant_id = %(t)s and u.subject_code = %(subject)s and u.grade = %(grade)s order by u.ord, l.ord",
}

# A step's mappings, by its key: the links it made between rows. Parameters as _OUTPUT's.
_MAPPINGS: dict[str, LiteralString] = {
    # each objective's links to the build's framework, with the fit the machine gave and the objective's old names
    "link": "select os.lo_code || '/' || os.framework_code || '/' || os.statement_code as key, os.lo_code as lo,"
    " lo.title as wording, coalesce(old.names, '{}') as old_names, os.statement_code as statement,"
    " fs.text as statement_text, os.relation as fit, os.source"
    " from objective_statement os"
    " join learning_objective lo on lo.tenant_id = os.tenant_id and lo.code = os.lo_code"
    " join framework_statement fs on fs.tenant_id = os.tenant_id and fs.framework_code = os.framework_code"
    "  and fs.code = os.statement_code"
    + OLD_NAMES
    + " where os.tenant_id = %(t)s and os.framework_code = %(source)s and lo.subject_code = %(subject)s"
    " and lo.band = %(grade)s and not lo.retired order by lo.ord nulls last, os.lo_code, os.statement_code",
    # each objective's place: its unit (none while unplaced) and its order in it
    "units": "select lo.code as lo, lo.title as wording, lo.unit_code as unit, u.title as unit_title, lo.unit_ord as at"
    " from learning_objective lo left join curriculum_unit u on u.tenant_id = lo.tenant_id and u.code = lo.unit_code"
    " where lo.tenant_id = %(t)s and lo.subject_code = %(subject)s and lo.band = %(grade)s and not lo.retired"
    " order by lo.ord nulls last, lo.code",
}


def version_label(p: dict[str, Any] | None) -> str | None:
    """How the fix log and a run name a prompt version: `<purpose> v<version>`."""
    return f"{p['purpose']} v{p['version']}" if p else None


def _prompt(conn: db.Conn, tenant: db.Id, purpose: str | None, subject: str) -> dict[str, Any] | None:
    """The words an AI step runs on: its purpose's active version for the subject (or the school's), else the newest,
    composed with the subject's live sheet as a run composes it (`prompt_sheet.for_run`, #1398). None for a step with no
    prompt."""
    if not purpose:
        return None
    row = conn.execute(
        "select id, tenant_id, subject, purpose, version, active, text, model from prompt where tenant_id = %s"
        " and purpose = %s and (subject is null or subject = %s) order by active desc, subject is null, version desc"
        " limit 1",
        (tenant, purpose, subject),
    ).fetchone()
    if row is None:
        return None
    got = prompt_sheet.for_run(conn, row, purpose, subject)
    return {k: got[k] for k in ("purpose", "version", "active", "text", "model")}


def prompt_of(conn: db.Conn, tenant: db.Id, step: str, subject: str) -> dict[str, Any] | None:
    """The prompt step `step` runs on now (its purpose's, as `_prompt`), None for a step that runs on none."""
    purpose = conn.execute(
        "select prompt_purpose from curriculum_step where tenant_id = %s and key = %s", (tenant, step)
    ).fetchone()
    return _prompt(conn, tenant, purpose["prompt_purpose"] if purpose else None, subject)


def build(conn: db.Conn, tenant: db.Id, build_id: str) -> dict[str, Any] | None:
    """One build with its chain, each step with what it made and its tabs: `answers` (what it wrote, row by row, or
    None where the Studio shows none). None when the school has no such build."""
    found = next((b for b in builds(conn, tenant) if b["id"] == build_id), None)
    if found is None:
        return None
    params = {
        "t": tenant,
        "subject": found["subject"],
        "grade": found["grade"],
        "source": found["source_ref"],
        "levels": (settings.config(conn, "stmt.band_level", {}, tenant=tenant) or {}).get(found["grade"]),
    }
    purposes = {
        r["key"]: r["prompt_purpose"]
        for r in conn.execute(
            "select key, prompt_purpose from curriculum_step where tenant_id = %s", (tenant,)
        )
    }
    for s in found["steps"]:
        # the words an AI step runs on: its purpose's active version for the subject (or the school's), else the newest
        s["prompt"] = _prompt(conn, tenant, purposes.get(s["key"]), found["subject"])
        # whether its prompt is a locked core with a subject sheet, changed on the step's prompt page (#1395)
        s["sheet"] = (
            bool(purposes.get(s["key"])) and prompt_sheet.core_version(purposes[s["key"]]) is not None
        )
        q = _ANSWERS.get(s["key"])
        s["answers"] = [dict(r) for r in conn.execute(q, params).fetchall()] if q else None
        q = _MAPPINGS.get(s["key"])
        s["mappings"] = [dict(r) for r in conn.execute(q, params).fetchall()] if q else None
        s["fixes"] = [
            {**r, "by": str(r["by"]), "at": r["at"].isoformat()}
            for r in conn.execute(
                'select target_table as "table", target_key as key, kind, "by", at, before, after, prompt_version'
                " from curriculum_fix where tenant_id = %s and build_id = %s and step_key = %s order by at desc, id",
                (tenant, build_id, s["key"]),
            ).fetchall()
        ]
    return found


class Refused(Exception):
    """A fix the Studio will not make, with the HTTP status that says why."""

    def __init__(self, status: int, words: str):
        super().__init__(words)
        self.status = status
