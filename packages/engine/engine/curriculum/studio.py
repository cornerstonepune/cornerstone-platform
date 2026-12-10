"""The Curriculum Studio's engine (ADR 0211): the builds a school has, each with its chain of steps and gates (the rows of
`curriculum_step`, ADR 0195 order) and, per step, what it made. Pages and the `curriculum run` workflow read and write
through here.

A step's output is the rows of its `output_table` that belong to the build, read from the existing tables, never copied:
the framework's statements at the grade's levels (`stmt.band_level`, every level when the grade has none), the
objectives of the subject and grade, their links to the framework, the units of the subject and grade, their lessons and
the question links of the objectives. A gate counts the rows of its table that were signed. A step with no table counts
nothing (None)."""

from typing import Any, LiteralString

from psycopg.types.json import Jsonb

from engine.core import db, history, settings

# Each output table's rows for one build: (key, machine-made, status, pre-educator). Parameters: tenant, subject, grade,
# source, levels (None = every level).
_LOS: LiteralString = (
    "select code from learning_objective where tenant_id = %(t)s and subject_code = %(subject)s and band = %(grade)s"
    " and not retired"
)
_UNITS: LiteralString = "select code from curriculum_unit where tenant_id = %(t)s and subject_code = %(subject)s and grade = %(grade)s"
_OUTPUT: dict[str, LiteralString] = {
    "framework_statement": "select code as key, false as machine, null as status, false as pre_educator"
    " from framework_statement where tenant_id = %(t)s and framework_code = %(source)s"
    " and (%(levels)s::text[] is null or level_code = any (%(levels)s::text[]))",
    "learning_objective": "select code as key, source = 'machine' as machine, null as status, false as pre_educator"
    " from learning_objective where tenant_id = %(t)s and subject_code = %(subject)s and band = %(grade)s"
    " and not retired",
    "objective_statement": "select lo_code || '/' || framework_code || '/' || statement_code as key,"
    " source = 'machine' as machine, null as status, false as pre_educator"
    " from objective_statement where tenant_id = %(t)s and framework_code = %(source)s and lo_code in ("
    + _LOS
    + ")",
    "curriculum_unit": "select code as key, true as machine, status, false as pre_educator from curriculum_unit"
    " where tenant_id = %(t)s and subject_code = %(subject)s and grade = %(grade)s",
    "lesson": "select code as key, true as machine, status, pre_educator from lesson"
    " where tenant_id = %(t)s and unit_code in (" + _UNITS + ")",
    "question_objective": "select id::text as key, true as machine, status, false as pre_educator"
    " from question_objective where tenant_id = %(t)s and status <> 'retired' and lo_code in (" + _LOS + ")",
}
SIGNED = ("signed", "live")
FLOW = "curriculum.studio"  # a step's run from the Studio: one flow_run, its request the build and the step


def _made(conn: db.Conn, tenant: db.Id, step: dict, build: dict) -> dict[str, Any]:
    table = step["output_table"]
    if table not in _OUTPUT:
        return {"count": None}
    levels = (settings.config(conn, "stmt.band_level", {}, tenant=tenant) or {}).get(build["grade"])
    params = {
        "t": tenant,
        "subject": build["subject_code"],
        "grade": build["grade"],
        "source": build["source_ref"],
        "levels": levels,
    }
    found = conn.execute(_OUTPUT[table], params).fetchall()
    if step["kind"] == "gate":
        return {"count": sum(r["status"] in SIGNED for r in found)}
    out: dict[str, Any] = {"count": len(found)}
    machine = {r["key"] for r in found if r["machine"]}
    fixed = {
        r["target_key"]
        for r in conn.execute(
            "select distinct target_key from curriculum_fix where tenant_id = %s and build_id = %s and step_key = %s"
            " and target_table = %s and coalesce(before, 'null') <> 'null' and before is distinct from after",
            (tenant, build["id"], step["key"], table),
        )
    }
    # a machine row a person removed is gone from the table but still counts as made: the machine made it wrong
    made = machine | fixed
    out["accuracy"] = len(machine - fixed) / len(made) if made else None
    if any(r["status"] for r in found):
        by_status: dict[str, int] = {}
        for r in found:
            by_status[r["status"]] = by_status.get(r["status"], 0) + 1
        out["by_status"] = by_status
    if table == "lesson":
        out["pre_educator"] = sum(r["pre_educator"] for r in found)
    return out


def builds(conn: db.Conn, tenant: db.Id) -> list[dict[str, Any]]:
    """Every build of the school, by subject then grade, each with its chain in order and what each step made."""
    steps = conn.execute(
        "select key, ord, name, kind, prompt_purpose, output_table from curriculum_step where tenant_id = %s order by ord",
        (tenant,),
    ).fetchall()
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
                        **_made(conn, tenant, s, b),
                    }
                    for s in steps
                ],
            }
        )
    return out


def record_fix(
    conn: db.Conn,
    tenant: db.Id,
    *,
    build_id: str,
    step_key: str,
    target_table: str,
    target_key: str,
    kind: str,
    before: Any,
    after: Any,
    by: db.Id,
    prompt_version: str | None = None,
) -> str:
    """Keep one human change to a machine output (ADR 0211 item 3): the step, the row changed (`target_table` and its key:
    an objective's, unit's or lesson's code, a link's `lo/framework/statement`, a question link's id), `kind` answer,
    mapping or prompt, before and after, who (a member of staff), and the prompt version that made the original. Call it
    in the same transaction as the change. The log is append-only; the database refuses an unknown step or build.
    Returns the fix's id."""
    return str(
        db.one(
            conn,
            "insert into curriculum_fix (tenant_id, build_id, step_key, target_table, target_key, kind, before, after,"
            ' prompt_version, "by") values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s) returning id',
            (
                tenant,
                build_id,
                step_key,
                target_table,
                target_key,
                kind,
                Jsonb(before),
                Jsonb(after),
                prompt_version,
                by,
            ),
        )["id"]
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
    # an objective beside the names educators taught it by: the skill sets whose kinds of question lead to it
    # (`question_objective`; a legacy question's kind is its rung's skill, ADR 0201), read, never copied
    "objectives": "select lo.code, lo.title as wording, coalesce(array_agg(distinct s.name)"
    " filter (where s.name is not null), '{}') as old_names"
    " from learning_objective lo"
    " left join question_objective q on q.tenant_id = lo.tenant_id and q.lo_code = lo.code and q.status <> 'retired'"
    " left join skill s on s.tenant_id = q.tenant_id and s.code = q.skill_set_code"
    " where lo.tenant_id = %(t)s and lo.subject_code = %(subject)s and lo.band = %(grade)s and not lo.retired"
    " group by lo.code, lo.title, lo.ord order by lo.ord nulls last, lo.code",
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
    " left join lateral (select array_agg(distinct s.name) as names from question_objective q"
    "  join skill s on s.tenant_id = q.tenant_id and s.code = q.skill_set_code"
    "  where q.tenant_id = lo.tenant_id and q.lo_code = lo.code and q.status <> 'retired') old on true"
    " where os.tenant_id = %(t)s and os.framework_code = %(source)s and lo.subject_code = %(subject)s"
    " and lo.band = %(grade)s and not lo.retired order by lo.ord nulls last, os.lo_code, os.statement_code",
    # each objective's place: its unit (none while unplaced) and its order in it
    "units": "select lo.code as lo, lo.title as wording, lo.unit_code as unit, u.title as unit_title, lo.unit_ord as at"
    " from learning_objective lo left join curriculum_unit u on u.tenant_id = lo.tenant_id and u.code = lo.unit_code"
    " where lo.tenant_id = %(t)s and lo.subject_code = %(subject)s and lo.band = %(grade)s and not lo.retired"
    " order by lo.ord nulls last, lo.code",
}


# Step 6's refused rows: the build's objectives with no lesson whose last try the checker refused (`lessons.make` keeps why
# in config `curriculum.gap.lesson.<objective>`). Parameters as _OUTPUT's.
_REFUSED: LiteralString = (
    "select lo.code as lo, lo.title as wording, c.value #>> '{}' as why from learning_objective lo"
    " join config c on c.tenant_id = lo.tenant_id and c.key = 'curriculum.gap.lesson.' || lo.code"
    " where lo.tenant_id = %(t)s and lo.subject_code = %(subject)s and lo.band = %(grade)s and not lo.retired"
    " and not exists (select 1 from lesson l where l.tenant_id = lo.tenant_id and l.lo_code = lo.code"
    " and l.status <> 'retired') order by lo.unit_ord nulls last, lo.code"
)


def _prompt(conn: db.Conn, tenant: db.Id, purpose: str | None, subject: str) -> dict[str, Any] | None:
    """The words an AI step runs on: its purpose's active version for the subject (or the school's), else the newest.
    None for a step with no prompt."""
    if not purpose:
        return None
    return conn.execute(
        "select purpose, version, active, text, model from prompt where tenant_id = %s and purpose = %s"
        " and (subject is null or subject = %s) order by active desc, subject is null, version desc limit 1",
        (tenant, purpose, subject),
    ).fetchone()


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
        s["run"] = _run(conn, tenant, build_id, s["key"])
        if s["key"] == "lessons":
            s["refused"] = [dict(r) for r in conn.execute(_REFUSED, params).fetchall()]
        # the words an AI step runs on: its purpose's active version for the subject (or the school's), else the newest
        s["prompt"] = _prompt(conn, tenant, purposes.get(s["key"]), found["subject"])
        q = _ANSWERS.get(s["key"])
        s["answers"] = [dict(r) for r in conn.execute(q, params).fetchall()] if q else None
        q = _MAPPINGS.get(s["key"])
        s["mappings"] = [dict(r) for r in conn.execute(q, params).fetchall()] if q else None
        s["fixes"] = [
            {**r, "by": str(r["by"]), "at": r["at"].isoformat()}
            for r in conn.execute(
                'select target_key as key, kind, "by", at, before, after, prompt_version from curriculum_fix'
                " where tenant_id = %s and build_id = %s and step_key = %s order by at desc, id",
                (tenant, build_id, s["key"]),
            ).fetchall()
        ]
    return found


def _run(conn: db.Conn, tenant: db.Id, build_id: str, step: str) -> dict[str, Any] | None:
    """The step's latest run from the Studio, or None: its state (running, paused, done, error) and how many items it did."""
    r = conn.execute(
        "select id, status, result, error from flow_run where tenant_id = %s and flow = %s"
        " and request ->> 'build' = %s and request ->> 'step' = %s order by started_at desc, created_at desc limit 1",
        (tenant, FLOW, build_id, step),
    ).fetchone()
    if r is None:
        return None
    state = "paused" if r["result"].get("paused") else {"ok": "done"}.get(r["status"], r["status"])
    return {"id": str(r["id"]), "state": state, "done": r["result"].get("done", 0), "error": r["error"]}


class Refused(Exception):
    """A fix the Studio will not make, with the HTTP status that says why."""

    def __init__(self, status: int, words: str):
        super().__init__(words)
        self.status = status


def _objective(conn: db.Conn, tenant: db.Id, build: dict, lo: str) -> dict:
    """Objective `lo`, when it is one of the build's (its subject and grade, not retired); refused otherwise."""
    found = conn.execute(
        "select code, title from learning_objective where tenant_id = %s and code = %s and subject_code = %s"
        " and band = %s and not retired",
        (tenant, lo, build["subject_code"], build["grade"]),
    ).fetchone()
    if found is None:
        raise Refused(404, f"{lo} is not an objective of this curriculum.")
    return found


Fixed = tuple[str, str, Any, Any]  # the table and key of the row changed, before, after


def _reword(conn: db.Conn, tenant: db.Id, build: dict, key: str, change: dict) -> Fixed:
    """Step 3, an answer: objective `key` takes `change["wording"]`."""
    was = _objective(conn, tenant, build, key)
    conn.execute(
        "update learning_objective set title = %s where tenant_id = %s and code = %s",
        (change["wording"], tenant, key),
    )
    return "learning_objective", key, {"wording": was["title"]}, {"wording": change["wording"]}


def _relink(conn: db.Conn, tenant: db.Id, build: dict, key: str, change: dict) -> Fixed:
    """Step 4, a mapping, by `change["action"]`: `keep`, `remove` or `change` link `key` (`lo/framework/statement`; a
    change to `change["statement"]` with `change["fit"]`), or `add` a link from objective `change["lo"]` to
    `change["statement"]` of the build's framework with `change["fit"]`. A link a person makes is the person's."""
    action = change["action"]
    if action == "add":
        lo, fw, before = _objective(conn, tenant, build, change["lo"])["code"], build["source_ref"], None
        key = f"{lo}/{fw}/{change['statement']}"
    else:
        lo, fw, st = key.split("/", 2)
        _objective(conn, tenant, build, lo)
        was = conn.execute(
            "select statement_code, relation from objective_statement where tenant_id = %s and lo_code = %s"
            " and framework_code = %s and statement_code = %s",
            (tenant, lo, fw, st),
        ).fetchone()
        if was is None or fw != build["source_ref"]:
            raise Refused(404, f"{key} is not a link of this curriculum.")
        before = {"statement": was["statement_code"], "fit": was["relation"]}
        if action == "keep":
            return "objective_statement", key, before, before
        conn.execute(
            "delete from objective_statement where tenant_id = %s and lo_code = %s and framework_code = %s"
            " and statement_code = %s",
            (tenant, lo, fw, st),
        )
        if action == "remove":
            return "objective_statement", key, before, None
    conn.execute(
        "insert into objective_statement (tenant_id, lo_code, framework_code, statement_code, relation, source)"
        " values (%s, %s, %s, %s, %s, 'person')",
        (tenant, lo, fw, change["statement"], change["fit"]),
    )
    return "objective_statement", key, before, {"statement": change["statement"], "fit": change["fit"]}


def _move(conn: db.Conn, tenant: db.Id, build: dict, key: str, change: dict) -> Fixed:
    """Step 5, a mapping: objective `key` moves to the end of unit `change["unit"]`, one of the build's units. The fix
    is against the unit the machine placed it in (or the objective, when the machine left it unplaced)."""
    _objective(conn, tenant, build, key)
    to = conn.execute(
        "select code from curriculum_unit where tenant_id = %s and code = %s and subject_code = %s and grade = %s",
        (tenant, change["unit"], build["subject_code"], build["grade"]),
    ).fetchone()
    if to is None:
        raise Refused(404, f"{change['unit']} is not a unit of this curriculum.")
    was = db.one(
        conn, "select unit_code from learning_objective where tenant_id = %s and code = %s", (tenant, key)
    )["unit_code"]
    conn.execute(
        "update learning_objective set unit_code = %s, unit_ord = (select coalesce(max(unit_ord), 0) + 1"
        " from learning_objective where tenant_id = %s and unit_code = %s) where tenant_id = %s and code = %s",
        (to["code"], tenant, to["code"], tenant, key),
    )
    table, target = ("curriculum_unit", was) if was else ("learning_objective", key)
    return table, target, {"lo": key, "unit": was}, {"lo": key, "unit": to["code"]}


_FIXES = {("objectives", "answer"): _reword, ("link", "mapping"): _relink, ("units", "mapping"): _move}


def fix(
    conn: db.Conn, tenant: db.Id, by: db.Id, *, build_id: str, step: str, kind: str, key: str, change: dict
) -> str:
    """One person's fix to what a step made, in the caller's transaction: the real row changes as that person's change
    (kept in `change_log` where the table keeps history) and one row joins the fix log. Returns the fix's id.
    Step 3, an answer: `key` an objective's code, `change` {"wording"}. Step 4, a mapping: `key` a link's
    `lo/framework/statement`, `change` {"action": "remove"}."""
    history.by(conn, f"staff:{by}", "a fix in the Curriculum Studio")
    the_build = conn.execute(
        "select subject_code, grade, source_ref from curriculum_build where tenant_id = %s and id::text = %s",
        (tenant, build_id),
    ).fetchone()
    if the_build is None:
        raise Refused(404, "The school has no such curriculum.")
    if (step, kind) not in _FIXES:
        raise Refused(400, f"Step {step} takes no {kind} fix here.")
    table, key, before, after = _FIXES[(step, kind)](conn, tenant, the_build, key, change)
    purpose = db.one(
        conn, "select prompt_purpose from curriculum_step where tenant_id = %s and key = %s", (tenant, step)
    )["prompt_purpose"]
    words = _prompt(conn, tenant, purpose, the_build["subject_code"])
    return record_fix(
        conn,
        tenant,
        build_id=build_id,
        step_key=step,
        target_table=table,
        target_key=key,
        kind=kind,
        before=before,
        after=after,
        by=by,
        prompt_version=f"{words['purpose']} v{words['version']}" if words else None,
    )
