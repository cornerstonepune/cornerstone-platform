"""One lesson in the Curriculum Studio (#1396, ADR 0211, drawing s5): read in Engage → Understand → Connect order (ADR 0195
item 6), with code's checks over its words as they stand now, the checker's note, and the questions of its objective at
each level. Signing is `sign`, by ADR 0200's rule (`lessons.sign_pre_educator`); a line is edited through `studio_fix`."""

from typing import Any

from engine.core import db
from engine.curriculum.studio import _OLD_NAMES, Refused

PARTS = ("engage", "understand", "connect")

_LESSON = (
    "select l.code, l.lo_code as lo, lo.title as objective, coalesce(old.names, '{}') as old_names, l.unit_code as unit,"
    " u.title as unit_title, l.title, l.outcome, l.engage_kind, l.engage, l.understand, l.connect, l.misconception,"
    " l.response, l.materials, l.minutes, l.status, l.pre_educator, l.made_by, l.checked_by, l.signed_by, l.signed_at,"
    " l.countersigned_by, l.countersigned_at, l.as_made, l.created_at, l.updated_at"
    " from lesson l join curriculum_unit u on u.tenant_id = l.tenant_id and u.code = l.unit_code"
    " join learning_objective lo on lo.tenant_id = l.tenant_id and lo.code = l.lo_code" + _OLD_NAMES + ""
    " where l.tenant_id = %(t)s and l.code = %(code)s and u.subject_code = %(subject)s and u.grade = %(grade)s"
)


def the_build(conn: db.Conn, tenant: db.Id, build_id: str) -> dict[str, Any]:
    """The build's subject and grade; refused (404) when the school has no such build."""
    found = conn.execute(
        "select id::text as id, subject_code, grade from curriculum_build where tenant_id = %s and id::text = %s",
        (tenant, build_id),
    ).fetchone()
    if found is None:
        raise Refused(404, "The school has no such curriculum.")
    return found


def row(conn: db.Conn, tenant: db.Id, build: dict[str, Any], code: str) -> dict[str, Any]:
    """Lesson `code` when it is one of the build's (a unit of its subject and grade); refused (404) otherwise."""
    found = conn.execute(
        _LESSON, {"t": tenant, "code": code, "subject": build["subject_code"], "grade": build["grade"]}
    ).fetchone()
    if found is None:
        raise Refused(404, f"{code} is not a lesson of this curriculum.")
    return found


def lesson(conn: db.Conn, tenant: db.Id, build_id: str, code: str, who: db.Id | None = None) -> dict[str, Any]:
    """Lesson `code` of build `build_id` as the page shows it: its objective (beside the names educators taught it by),
    its unit, its three parts in order, its mistake and what to say back, its materials and where it stands."""
    build = the_build(conn, tenant, build_id)
    r = row(conn, tenant, build, code)
    return {
        "code": r["code"],
        "build": build["id"],
        "lo": r["lo"],
        "objective": r["objective"],
        "old_names": list(r["old_names"]),
        "unit": r["unit"],
        "unit_title": r["unit_title"],
        "title": r["title"],
        "outcome": r["outcome"],
        "engage_kind": r["engage_kind"],
        "parts": [{"part": p, "minutes": r[p].get("minutes"), "steps": list(r[p]["steps"])} for p in PARTS],
        "misconception": r["misconception"],
        "response": r["response"],
        "materials": list(r["materials"]),
        "minutes": r["minutes"],
        "status": r["status"],
        "pre_educator": r["pre_educator"],
    }
