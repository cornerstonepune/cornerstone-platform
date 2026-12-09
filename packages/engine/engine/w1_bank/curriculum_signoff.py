"""#1360: the maths signer signs one grade's Cambridge links and question tags (ADR 0195 A5; Nimish, 9 Dec 2026).

The page `/setup/curriculum/sign-off` shows what the machine linked; this is the one door it writes through. Only the person config
`curriculum.signer.<subject>` names answers or signs here: anyone else is refused (409) in plain words. The grade must be one of config
`curriculum.scope`'s grades, and its subject is that scope's. Code decides everything; no model, no name in code.

`sign`: `curriculum_confirm.confirm` (the grade's machine rows become a person's, one approval row) and every `question_objective` of the
grade's objectives with status `checked` becomes `live` (signed_by the signer, signed_at now): one transaction. `sent_back` and `draft` rows
are never touched. A second sign changes nothing.
`answer`: one answer on one row, each kept as an `approval` row (kind `curriculum_link`) so it is logged:
  fine       a machine link of the grade becomes the person's (the `source` word only)
  wrong      that one machine link is deleted ("Not quite" on the Looks fine list is the same)
  pick       a `sent_back` kind takes an objective from its shortlist and becomes `checked`
  school_own an objective with no Cambridge code gets its reason (`curriculum.no_statement.<lo>`, goal a8 reads it)
"""

import uuid
from typing import Any

import psycopg.errors

from engine.core import db, settings
from engine.w1_bank import curriculum_confirm
from engine.w1_bank.curriculum_confirm import Refused

ACTIONS = ("fine", "wrong", "pick", "school_own")


def _tenant(conn: db.Conn, staff: Any) -> db.Id:
    """The school the signer works for: every setting is read and written for it, never for a default."""
    return db.one(conn, "select tenant_id from staff where id = %s", (staff,))["tenant_id"]


def _scope(conn: db.Conn, grade: str, tenant: db.Id) -> str:
    scope = settings.config(conn, "curriculum.scope", tenant=tenant) or {}
    if not scope.get("subject") or grade not in (scope.get("grades") or []):
        raise Refused(f"{grade or 'That grade'} is not in this school's curriculum scope.", 422)
    return scope["subject"]


def _signer(conn: db.Conn, staff: Any, subject: str, tenant: db.Id) -> None:
    named = settings.config(conn, f"curriculum.signer.{subject}", tenant=tenant)
    if not named or str(named) != str(staff):
        raise Refused("Only the person the school named as the maths signer can sign or answer here.", 409)


def _log(
    conn: db.Conn, staff: Any, email: str, target: str, decision: str, reason: str | None = None
) -> None:
    conn.execute(
        "insert into approval (tenant_id, kind, target, decision, reason, by)"
        " select tenant_id, 'curriculum_link', %s, %s, %s, %s from staff where id = %s",
        (f"{target}~{uuid.uuid4().hex[:8]}", decision, reason, email, staff),
    )


def name_signer(conn: db.Conn, staff: Any, email: str) -> str:
    """#1375: name `staff` the signer of the school's curriculum subject when no one is named; the named person again changes nothing;
    anyone else is refused. Logged as an approval row. → the subject."""
    tenant = _tenant(conn, staff)
    subject = (settings.config(conn, "curriculum.scope", tenant=tenant) or {}).get("subject")
    if not subject:
        raise Refused("This school has no curriculum subject in scope.", 422)
    key = f"curriculum.signer.{subject}"
    named = settings.config(conn, key, tenant=tenant)
    if named and str(named) != str(staff):
        raise Refused(
            "Another person is already the signer; only they, or a change of setting, can hand it over.", 409
        )
    if not named:
        settings.put(
            conn,
            key,
            str(staff),
            tenant=tenant,
            description="the curriculum signer, named by curriculum signer",
        )
        _log(
            conn,
            staff,
            email,
            f"signer~{subject}",
            "approved",
            "named themselves the signer by the curriculum run",
        )
    return subject


def sign(conn: db.Conn, staff: Any, email: str, grade: str) -> dict:
    """Sign one grade: its machine links to a person's, its `checked` question kinds to `live`. → counts."""
    tenant = _tenant(conn, staff)
    subject = _scope(conn, grade, tenant)
    _signer(conn, staff, subject, tenant)
    with conn.transaction():
        done = curriculum_confirm.confirm(conn, staff, email, grade, subject)
        tags = conn.execute(
            "update question_objective q set status = 'live', signed_by = %s, signed_at = now(), updated_at = now()"
            " where q.tenant_id = %s and q.status = 'checked' and exists (select 1 from learning_objective lo where lo.tenant_id = q.tenant_id"
            " and lo.code = q.lo_code and not lo.retired and lo.band = %s and lo.subject_code = %s)",
            (staff, tenant, grade, subject),
        ).rowcount
    return {"links": done["statements"], "tags": tags, "changed": done["changed"] + tags}


def odd_extends(conn: db.Conn, staff: Any, grade: str) -> list[dict[str, str]]:
    """The grade's machine links the page lists as odd of the `extends` kind: relation extends, the statement's level not the grade's
    first band level (config `stmt.band_level`). Never the `single partly` kind. Each is `{lo, framework, statement}`."""
    tenant = _tenant(conn, staff)
    subject = _scope(conn, grade, tenant)
    first = ((settings.config(conn, "stmt.band_level", tenant=tenant) or {}).get(grade) or [None])[0]
    frameworks = [
        f
        for f, r in (settings.config(conn, "stmt.scope", tenant=tenant) or {}).items()
        if r.get("subject") == subject
    ]
    rows = conn.execute(
        "select os.lo_code, os.framework_code, os.statement_code from objective_statement os"
        " join learning_objective lo on lo.tenant_id = os.tenant_id and lo.code = os.lo_code and not lo.retired"
        " and lo.band = %s and lo.subject_code = %s"
        " join framework_statement s on s.tenant_id = os.tenant_id and s.framework_code = os.framework_code"
        " and s.code = os.statement_code"
        " where os.tenant_id = %s and os.framework_code = any(%s) and os.relation = 'extends' and os.source = 'machine'"
        " and s.level_code is distinct from %s order by os.lo_code, os.framework_code, os.statement_code",
        (grade, subject, tenant, frameworks, first),
    ).fetchall()
    return [
        {"lo": r["lo_code"], "framework": r["framework_code"], "statement": r["statement_code"]} for r in rows
    ]


def drop_odd(conn: db.Conn, staff: Any, email: str, grade: str) -> int:
    """Delete the grade's odd `extends` machine links as "Wrong" answers do (same check, same log). → how many."""
    links = odd_extends(conn, staff, grade)
    for ref in links:
        answer(conn, staff, email, grade, "wrong", ref)
    return len(links)


def _shortlist(conn: db.Conn, grade: str, subject: str, skill_set: str, tenant: db.Id) -> set[str]:
    """The objectives a kind may be given: those under the kind's skill's registry links, of the grade and subject (as
    `curriculum.link_questions` shortlists them)."""
    rows = conn.execute(
        "select distinct o.code from skill_registry_link l"
        " join learning_objective_skill los on los.tenant_id = l.tenant_id and los.skill_code = l.registry_skill"
        " join learning_objective o on o.tenant_id = l.tenant_id and o.code = los.lo_code"
        " where l.tenant_id = %s and l.skill_code = %s and o.band = %s and o.subject_code = %s and not o.retired",
        (tenant, skill_set, grade, subject),
    ).fetchall()
    return {r["code"] for r in rows}


def answer(conn: db.Conn, staff: Any, email: str, grade: str, action: str, ref: dict[str, str]) -> dict:
    """One answer on the page (see the module words). `ref`: lo, framework, statement for a link; kind ("<skill set>/<template>") and lo
    for a pick; lo for school_own."""
    tenant = _tenant(conn, staff)
    subject = _scope(conn, grade, tenant)
    _signer(conn, staff, subject, tenant)
    if action not in ACTIONS:
        raise Refused("That is not an answer this page takes.", 422)
    lo = (ref.get("lo") or "").strip()
    with conn.transaction():
        if not conn.execute(
            "select 1 from learning_objective where tenant_id = %s and code = %s and band = %s and subject_code = %s"
            " and not retired",
            (tenant, lo, grade, subject),
        ).fetchone():
            raise Refused(f"{lo or 'That objective'} is not a live {grade} objective of this subject.", 422)
        target = f"{grade}~{subject}~{action}:{lo}"
        if action in ("fine", "wrong"):
            fw, st = ref.get("framework", ""), ref.get("statement", "")
            where = "tenant_id = %s and lo_code = %s and framework_code = %s and statement_code = %s and source = 'machine'"
            if action == "fine":
                n = conn.execute(
                    f"update objective_statement set source = 'person', updated_at = now() where {where}",
                    (tenant, lo, fw, st),
                ).rowcount
            else:
                n = conn.execute(
                    f"delete from objective_statement where {where}", (tenant, lo, fw, st)
                ).rowcount
            if not n:
                raise Refused("That link is not one the machine made any more.", 409)
            _log(
                conn,
                staff,
                email,
                f"{target}:{st}",
                "approved" if action == "fine" else "sent_back",
                None if action == "fine" else f"Link to {st} taken away: not quite.",
            )
        elif action == "pick":
            ss, _, tpl = (ref.get("kind") or "").partition("/")
            if lo not in _shortlist(conn, grade, subject, ss, tenant):
                raise Refused("That objective is not on this kind's shortlist.", 422)
            try:
                n = conn.execute(
                    "update question_objective set lo_code = %s, status = 'checked', checked_by = %s,"
                    " reason = 'chosen by the signer', updated_at = now()"
                    " where tenant_id = %s and skill_set_code = %s and template = %s and status = 'sent_back'"
                    " and exists (select 1 from learning_objective g where g.tenant_id = question_objective.tenant_id"
                    " and g.code = question_objective.lo_code and g.band = %s and g.subject_code = %s)",
                    (lo, f"person:{email}", tenant, ss, tpl, grade, subject),
                ).rowcount
            except psycopg.errors.UniqueViolation:
                raise Refused("That kind of question already has an objective.", 409) from None
            if not n:
                raise Refused("That kind of question is not waiting for you.", 409)
            _log(conn, staff, email, f"{grade}~{subject}~pick:{ss}/{tpl}", "approved")
        else:
            settings.put(
                conn,
                f"curriculum.no_statement.{lo}",
                f"The school's own: no Cambridge code (said by {email})",
                tenant=tenant,
            )
            _log(conn, staff, email, target, "approved")
    return {"done": action}
