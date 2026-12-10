"""One lesson in the Curriculum Studio (#1396, ADR 0211, drawing s5): read in Engage → Understand → Connect order (ADR 0195
item 6), with code's checks over its words as they stand now, the checker's note, and the questions of its objective at
each level. Signing is `sign`, by ADR 0200's rule (`lessons.sign_pre_educator`); a line is edited through `studio_fix`."""

from typing import Any

from engine.core import db, history
from engine.curriculum import lessons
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
        "signing": signing(conn, tenant, build, r, who),
    }


def version(conn: db.Conn, tenant: db.Id, code: str) -> int:
    """The lesson as it stands: 1 as the machine made it, one more for each person's fix to it since (the fix log)."""
    return 1 + db.one(
        conn,
        "select count(*) as n from curriculum_fix where tenant_id = %s and target_table = 'lesson' and target_key = %s",
        (tenant, code),
    )["n"]


def _next(r: dict[str, Any], alone: bool) -> str | None:
    """What the lesson waits for: `sign` (checked), `countersign` (an educator signed, the setting off), or nothing."""
    if r["status"] == "checked":
        return "sign"
    if r["status"] == "signed" and not alone:
        return "countersign"
    return None


def _may(r: dict[str, Any], step: str | None, alone: bool, signer: str | None, who: db.Id | None) -> bool:
    """ADR 0200 (setting on): only the named signer signs. ADR 0195 G2 (off): an educator who is not the named signer
    signs, then the named signer, who did not sign it, countersigns."""
    if step is None or who is None or signer is None:
        return False
    named = signer == str(who)
    if alone or step == "countersign":
        return named and (step == "sign" or str(r["signed_by"]) != str(who))
    return not named


def signing(conn: db.Conn, tenant: db.Id, build: dict[str, Any], r: dict[str, Any], who: db.Id | None) -> dict[str, Any]:
    """Where the lesson's signatures stand: the mode the setting puts signing in, the subject's named signer, what the
    lesson waits for, whether `who` may give it, the version on the page, and who signed and countersigned when."""
    alone = lessons.single_signer(conn, tenant)
    signer = lessons.signer_of(conn, tenant, build["subject_code"])
    step = _next(r, alone)
    at = lambda v: v.isoformat() if v else None  # noqa: E731
    return {
        "mode": "pre_educator" if alone else "educator_then_countersign",
        "signer": signer,
        "next": step,
        "can_sign": _may(r, step, alone, signer, who),
        "version": version(conn, tenant, r["code"]),
        "signed_by": str(r["signed_by"]) if r["signed_by"] else None,
        "signed_at": at(r["signed_at"]),
        "countersigned_by": str(r["countersigned_by"]) if r["countersigned_by"] else None,
        "countersigned_at": at(r["countersigned_at"]),
    }


def sign(conn: db.Conn, tenant: db.Id, build_id: str, code: str, who: db.Id, seen: int) -> dict[str, Any]:
    """`who` signs lesson `code`, and only it, at version `seen`, by the setting's rule (ADR 0200 on: the named signer
    alone, live and marked pre-educator, `lessons.sign_pre_educator`; off: ADR 0195 G2, `lessons.sign_g2`). Refused:
    409 for a lesson changed since `seen` or not waiting for a signature, 403 for the wrong person. Returns where its
    signatures now stand."""
    build = the_build(conn, tenant, build_id)
    r = row(conn, tenant, build, code)
    if version(conn, tenant, code) != seen:
        raise Refused(409, f"Lesson {code} changed since you read it; read it again before signing.")
    alone = lessons.single_signer(conn, tenant)
    step = _next(r, alone)
    if step is None:
        raise Refused(409, f"Lesson {code} is {r['status']}; it is not waiting for a signature.")
    history.by(conn, f"staff:{who}", "a lesson signed in the Curriculum Studio")
    try:
        if alone:
            lessons.sign_pre_educator(conn, tenant, build["grade"], who, code, build["subject_code"])
        else:
            lessons.sign_g2(conn, tenant, build["subject_code"], code, who)
    except lessons.NotAllowed as no:
        raise Refused(403, str(no)) from no
    return signing(conn, tenant, build, row(conn, tenant, build, code), who)
