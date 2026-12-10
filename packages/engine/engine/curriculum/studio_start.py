"""Starting a curriculum in the Studio (#1397, ADR 0211, drawing s2): a subject, a grade, a source (a framework already in
the library, or the school's own objectives) and the strands chosen become one `curriculum_build` row. Everything the
wizard offers is read from rows (subjects, grades, `framework` and its statements, `stmt.scope`, `stmt.band_level`), so a
second subject needs no code."""

from typing import Any

from psycopg.errors import UniqueViolation

from engine.core import db, settings
from engine.curriculum import lessons, studio_run
from engine.curriculum.studio import Refused
from engine.curriculum.studio_objectives import _ORDER, _STATEMENTS, _params, statements

SOURCES = ("framework", "objectives")  # a textbook is a later slice
TO_GATE_1 = ("objectives", "link", "units")  # what Start runs: steps 3 to 5, then the chain waits at gate 1
ON_START_ONLY = (
    "objectives",
)  # run by Start only: rerunning step 3 on its own from the run page is a later ticket


def begin(
    tenant: db.Id, by: db.Id, subject: str, grade: str, source_kind: str, source_ref: str,
    strands: list[str],
) -> str:  # fmt: skip
    """The build's row, committed on its own connection (the page then watches it); returns its id. Refused (409) when
    the school already builds that subject and grade from that source."""
    with db.connect() as conn:
        try:
            with conn.transaction():
                made = db.one(
                    conn,
                    "insert into curriculum_build (tenant_id, subject_code, grade, source_kind, source_ref, strands,"
                    " started_by) values (%s, %s, %s, %s, %s, %s, %s) returning id::text as id",
                    (tenant, subject, grade, source_kind, source_ref, strands, by),
                )["id"]
        except UniqueViolation as e:
            raise Refused(409, "This subject and grade is already being built from this source.") from e
        conn.commit()
    return made


def library(
    conn: db.Conn, tenant: db.Id, subject: str = "", grade: str = "", framework: str = ""
) -> dict[str, Any]:
    """What the wizard offers, from rows: the school's subjects and grades; the subject's frameworks in the library (those
    `stmt.scope` files under it), each with its statements of the kinds in scope, the levels `stmt.band_level` gives the
    grade and how many statements that is; the framework's strands at those levels, each with its statement codes, its
    statements and how many of the subject and grade's objectives already hold one; and the subject and grade's own
    objectives and units."""
    subjects = [
        {"code": r["code"], "name": r["name"]}
        for r in conn.execute(
            "select code, coalesce(label, name) as name from subject where tenant_id = %s order by name",
            (tenant,),
        )
    ]
    grades = [
        dict(r)
        for r in conn.execute("select code, name from grade where tenant_id = %s order by ord", (tenant,))
    ]
    scope = settings.config(conn, "stmt.scope", {}, tenant=tenant) or {}
    levels = (settings.config(conn, "stmt.band_level", {}, tenant=tenant) or {}).get(grade) or []
    frameworks = []
    for r in conn.execute(
        "select code, name from framework where tenant_id = %s and code = any(%s) order by name",
        (tenant, [c for c, rule in scope.items() if subject and rule.get("subject") == subject]),
    ):
        kinds = scope[r["code"]].get("kinds") or []
        counted = db.one(
            conn,
            "select count(*) filter (where kind = any(%s)) as statements,"
            " count(*) filter (where kind = any(%s) and level_code = any(%s)) as at_grade"
            " from framework_statement where tenant_id = %s and framework_code = %s",
            (kinds, kinds, levels, tenant, r["code"]),
        )
        frameworks.append({"code": r["code"], "name": r["name"], "levels": levels, **counted})
    strands = []
    if framework in [f["code"] for f in frameworks]:
        b = {"source_kind": "framework", "source_ref": framework, "grade": grade, "subject_code": subject}
        p = _params(conn, tenant, b)
        held = {s["code"] for s in statements(conn, tenant, b)} - {
            s["code"] for s in statements(conn, tenant, b, waiting=True)
        }
        by: dict[str, dict[str, Any]] = {}
        for s in conn.execute(_STATEMENTS + _ORDER, p).fetchall():
            row = by.setdefault(
                s["area"] or "", {"strand": s["area"] or "", "codes": [], "statements": 0, "lo": set()}
            )
            head = s["code"].split(".", 1)[0]
            if head not in row["codes"]:
                row["codes"].append(head)
            row["statements"] += 1
            if s["code"] in held:
                row["lo"].update(_holders(conn, tenant, b, s["code"]))
        strands = [
            {**{k: v for k, v in r.items() if k != "lo"}, "objectives": len(r["lo"])} for r in by.values()
        ]
    own = db.one(
        conn,
        "select (select count(*) from learning_objective where tenant_id = %(t)s and subject_code = %(s)s"
        " and band = %(g)s and not retired) as objectives, (select count(*) from curriculum_unit where tenant_id = %(t)s"
        " and subject_code = %(s)s and grade = %(g)s and status <> 'retired') as units",
        {"t": tenant, "s": subject, "g": grade},
    )
    return {
        "subjects": subjects,
        "grades": grades,
        "frameworks": frameworks,
        "strands": strands,
        "own": dict(own),
    }


def _holders(conn: db.Conn, tenant: db.Id, b: dict[str, Any], code: str) -> set[str]:
    """The live objectives of the subject and grade that hold statement `code`: made from it or linked to it."""
    return {
        r["code"]
        for r in conn.execute(
            "select l.code from learning_objective l where l.tenant_id = %(t)s and l.band = %(grade)s"
            " and l.subject_code = %(subject)s and not l.retired and (l.source_text = %(fw)s || ' ' || %(c)s"
            " or exists (select 1 from objective_statement o where o.tenant_id = l.tenant_id and o.lo_code = l.code"
            " and o.framework_code = %(fw)s and o.statement_code = %(c)s and o.relation = any(%(relations)s::text[])))",
            {**_params(conn, tenant, b), "c": code},
        )
    }


def link_only(conn: db.Conn, tenant: db.Id, b: dict[str, Any]) -> list[str] | None:
    """What step 4 of a new build asks about (#1397): [] for every statement waiting for a link, the waiting statements
    of its strands when some are chosen, None when it has nothing to ask (no framework, or none of its strands waits)."""
    if not b["source_ref"]:
        return None
    if not b["strands"]:
        return []
    ours = {s["code"] for s in statements(conn, tenant, b)}
    only = [s.code for s in studio_run._statements(conn, tenant, b, [])[1] if s.code in ours]
    return only or None


def start_estimate(conn: db.Conn, tenant: db.Id, b: dict[str, Any]) -> dict[str, Any]:
    """What Start would run, steps 3 to 5 (`TO_GATE_1`), priced by code before the build exists: each step
    as `estimate` prices it, the statements the source gives the grade, and the totals. Nothing is written."""
    steps = []
    for step in TO_GATE_1:
        only = link_only(conn, tenant, b) if step == "link" else []
        if only is None:
            items, rupees, worst = 0, 0.0, 0.0
        else:
            try:
                items, rupees, worst = studio_run._PRICES[step](conn, tenant, b, only)
            except lessons.NotInScope as e:
                raise Refused(409, str(e)) from e
        steps.append({"step": step, "items": items, "rupees": rupees, "worst_rupees": worst})
    return {
        "steps": steps,
        "rupees": sum(s["rupees"] for s in steps),
        "worst_rupees": sum(s["worst_rupees"] for s in steps),
        "statements": len(statements(conn, tenant, b)),
    }


def check_start(conn: db.Conn, tenant: db.Id, b: dict[str, Any]) -> dict[str, Any]:
    """Refused before anything is made: a source the Studio cannot start from (400), a subject or grade the school does
    not have (400), and steps 3 to 5 whose worst case would take any of their campaigns past its cap (402). Returns the
    estimate."""
    if b["source_kind"] not in SOURCES:
        raise Refused(
            400, "A curriculum starts from a framework in the library or from the school's own objectives."
        )
    if b["source_kind"] == "framework" and not b["source_ref"]:
        raise Refused(400, "Choose a framework from the library.")
    known = db.one(
        conn,
        "select exists (select 1 from subject where tenant_id = %(t)s and code = %(s)s)"
        " and exists (select 1 from grade where tenant_id = %(t)s and code = %(g)s) as ok",
        {"t": tenant, "s": b["subject_code"], "g": b["grade"]},
    )["ok"]
    if not known:
        raise Refused(400, "The school has no such subject or grade.")
    est = start_estimate(conn, tenant, b)
    for s in est["steps"]:
        studio_run._within_cap(conn, s["step"], s["worst_rupees"])
    return est
