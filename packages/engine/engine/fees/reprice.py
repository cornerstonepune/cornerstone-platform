"""`fees.reprice`: a child's next-year grade changed by the office reprices that year's fee (ADR 0178).

The family import guessed each child's next-year grade (one up, ADR 0143) and `engine fees raise` priced it (ADR 0144).
When the office corrects the grade, this updates the programme and, if the year is already charged, reverses the
child's lines and the family's sibling benefit and raises the family again, in one transaction. Money is never
edited: every change is a reversal plus a new line. No name is read or logged."""

from decimal import Decimal
from typing import TypedDict

from engine.core import db
from engine.fees import charges, plan


class Repriced(TypedDict):
    repriced: bool  # False: the year was not charged for the child yet (or is a copied year): only the programme changed
    before: Decimal  # the family's live charges in the year's plan before (0 when not charged)
    after: Decimal  # the same after
    agreed: bool  # the child's year has an agreed fee (ADR 0228): the programme moved, the fee stayed


def child(
    conn: db.Conn,
    child_id: str,
    year_label: str,
    grade: str,
    *,
    campus: str,
    daycare: bool,
    by: str,
    why: str,
) -> Repriced:
    """Set the child's `year_programme` for `year_label` to (grade, campus, daycare) as the office's (`set_by 'office'`,
    `note` = why, `recorded_by` = by) and reprice, in one transaction (`with conn.transaction()`): both or neither.
    The school is `tenant.slug = db.tenant_slug()`.

    Refused (ValueError, nothing written):
    - `why` blank → "Say the reason: the office's correction always has one."
    - the child has no programme for that year in this school → LookupError("This child has no programme for that year.")
    - same grade, campus and daycare as now → nothing changes; returns repriced False with before == after.
    - the year is charged for the child (below) and has no fee for `grade` (`plan.annual_fee(...)` is None) →
      ValueError("There is no 2027-28 fee for <grade.name>."). An uncharged child may move to such a grade (only the
      programme moves).
    - the year is charged for the child and the family holds a live pay-in-full benefit line in the plan →
      ValueError("This family paid the year in full: correct its fee by hand.") (a new sibling benefit could break the
      benefit cap the pay-in-full line was sized to).
    The programme row is read `for update`, so two saves at once run one after the other.

    Reprice only when the plan of `year_label` has `rules = 'computed'` and the child has a live instalment line in it:
    1. Reverse (kind 'reversal', `reverses` = the line, amount = minus it, note "grade <old> → <new>: <why>") every live
       instalment line of the child in that plan and every live sibling-benefit line of the child's family in that
       plan. Nothing else: the one-time fee (charged once whatever the grade), late fees, referral and switching
       benefits and service lines (daycare, after-school, transport) stay as they are.
    2. Raise the family again for that plan with `charges.raise_year`'s rules limited to this family (the child gets the
       new grade's schedule; the family's sibling benefit is worked out afresh; untouched siblings keep their lines).
    A child whose year has an agreed fee (`fee_agreement`, ADR 0228) is never repriced: the programme moves, the agreed
    instalments stay, and `agreed` is True so the page can say so.
    Payments are never touched. `before`/`after` = the sum of the family's live lines in the plan."""
    if not why.strip():
        raise ValueError("Say the reason: the office's correction always has one.")
    t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    with conn.transaction():
        yp = conn.execute(
            "select yp.id, yp.grade_code, yp.campus_id, yp.daycare, yp.joined_on, fc.family_id"
            " from year_programme yp join academic_year y on y.id = yp.academic_year_id"
            " left join family_child fc on fc.child_id = yp.child_id"
            " where yp.tenant_id = %s and yp.child_id = %s and y.label = %s for update of yp",
            (t, child_id, year_label),
        ).fetchone()
        if yp is None:
            raise LookupError("This child has no programme for that year.")
        fp = _computed_plan(conn, t, year_label)
        family = yp["family_id"]
        charged = fp is not None and family is not None and charges._has_instalment(conn, fp, child_id)
        if charged and fp is not None and family is not None:
            if plan.annual_fee(fp, grade, yp["joined_on"]) is None:
                name = conn.execute(
                    "select name from grade where tenant_id = %s and code = %s", (t, grade)
                ).fetchone()
                raise ValueError(f"There is no {year_label} fee for {name['name'] if name else grade}.")
            if conn.execute(
                "select 1 from fee_charge c where c.plan_id = %s and c.family_id = %s and c.kind = 'benefit'"
                " and c.benefit = 'pay_in_full'" + charges.LIVE,
                (fp.id, family),
            ).fetchone():
                raise ValueError("This family paid the year in full: correct its fee by hand.")
        before = (
            _family_total(conn, fp, family)
            if charged and fp is not None and family is not None
            else Decimal(0)
        )
        same = (yp["grade_code"], str(yp["campus_id"]), yp["daycare"]) == (grade, str(campus), daycare)
        kept = charged and fp is not None and charges.agreed(conn, fp.id, child_id)
        if same:
            return Repriced(repriced=False, before=before, after=before, agreed=kept)
        conn.execute(
            "update year_programme set grade_code = %s, campus_id = %s, daycare = %s, set_by = 'office', note = %s,"
            " recorded_by = %s, updated_at = now() where id = %s",
            (grade, campus, daycare, why, by, yp["id"]),
        )
        if fp is None or family is None or not charged or yp["grade_code"] == grade or kept:
            return Repriced(repriced=False, before=before, after=before, agreed=kept)
        note = f"grade {yp['grade_code'] or 'Daycare'} \u2192 {grade}: {why}"
        # only the child's instalments and the family's sibling benefit are redone: everything else stays
        for line in conn.execute(
            "select c.id from fee_charge c where c.plan_id = %s and ((c.child_id = %s and c.kind = 'instalment')"
            " or (c.family_id = %s and c.kind = 'benefit' and c.benefit = 'sibling'))" + charges.LIVE,
            (fp.id, child_id, family),
        ).fetchall():
            conn.execute(
                "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on,"
                " reverses, note, recorded_by) select tenant_id, plan_id, family_id, child_id, 'reversal', label,"
                " -amount, due_on, id, %s, %s from fee_charge where id = %s",
                (note, by, line["id"]),
            )
        charges.raise_year(conn, year_label, by=by, family=family)
        return Repriced(repriced=True, before=before, after=_family_total(conn, fp, family), agreed=False)


def _computed_plan(conn: db.Conn, tenant: db.Id, year_label: str) -> plan.Plan | None:
    try:
        fp = plan.load(conn, tenant, year_label)
    except LookupError:
        return None
    computed = conn.execute(
        "select 1 from fee_plan where id = %s and rules = 'computed'", (fp.id,)
    ).fetchone()
    return fp if computed else None


def _family_total(conn: db.Conn, fp: plan.Plan, family: db.Id) -> Decimal:
    return db.one(
        conn,
        "select coalesce(sum(c.amount), 0) as n from fee_charge c where c.plan_id = %s and c.family_id = %s"
        + charges.LIVE,
        (fp.id, family),
    )["n"]
