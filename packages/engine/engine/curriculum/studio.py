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

from engine.core import db, settings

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
            " and target_table = %s",
            (tenant, build["id"], step["key"], table),
        )
    }
    out["accuracy"] = len(machine - fixed) / len(machine) if machine else None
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
        conn.execute(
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
        ).fetchone()["id"]
    )
