"""Running a step of one curriculum from the Curriculum Studio (ADR 0211, #1393): price it by code, start it as a
`flow_run` worked in the background, pause it between items. The work is the same engine functions the `curriculum run`
workflow calls (step 4 `stmt_match`, step 5 `units`, step 6 `lessons`, step 8 `link_questions`); nothing here changes
what they do."""

from typing import Any

from engine.core import db
from engine.curriculum import lessons, units
from engine.curriculum.studio import Refused


def _build(conn: db.Conn, tenant: db.Id, build_id: str) -> dict[str, Any]:
    found = conn.execute(
        "select id, subject_code, grade, source_ref from curriculum_build where tenant_id = %s and id::text = %s",
        (tenant, build_id),
    ).fetchone()
    if found is None:
        raise Refused(404, "The school has no such curriculum.")
    return found


def estimate(conn: db.Conn, tenant: db.Id, build_id: str, step: str) -> dict[str, Any]:
    """What running `step` of the build would do and cost, by code: no call, no row written."""
    b = _build(conn, tenant, build_id)
    if step == "lessons":
        e = lessons.estimate(conn, tenant, b["grade"])
        return {"step": step, "items": e.lessons, "rupees": e.rupees, "worst_rupees": e.worst_rupees}
    plan = units.plan(conn, tenant, b["grade"])
    return {"step": step, "items": sum(len(u.los) for u in plan.units), "rupees": 0.0, "worst_rupees": 0.0}
