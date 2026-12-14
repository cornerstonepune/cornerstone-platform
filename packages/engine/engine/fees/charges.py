"""`engine fees raise <year>`: every enrolled child's charges for a school year, with the sibling benefit (ADR 0144).

A child is charged when they have a `year_programme` for the plan's school year (`academic_year.label` =
`fee_plan.year_label`), are active, and are in a family (`family_child`). The lines are `plan.schedule`'s. Money is never
edited: a run adds what is missing and changes nothing already there, so a second run adds nothing."""

from datetime import date
from decimal import Decimal
from typing import Any, Final, TypedDict

import psycopg

from engine.core import db, settings
from engine.fees import plan

SIBLING = "sibling"
# a fee_charge row (alias c) that nothing reverses: money is never edited, so "live" is read, not stored
LIVE: Final = " and c.kind <> 'reversal' and not exists (select 1 from fee_charge r where r.reverses = c.id)"
# a copied year (engine fees carry) has no bands or rules: the 2027-28 checks read only computed plans
COMPUTED: Final = " and c.plan_id in (select id from fee_plan where rules = 'computed')"


class Counts(TypedDict):
    children: int  # children with a programme for the year
    charged: int  # children charged by this run
    already: int  # children who already had a live instalment line: left as they are
    no_band: int  # a grade with no fee band: not charged
    no_family: int  # a programme but no family: not charged
    lines: int  # fee_charge rows added (benefits included)
    siblings: int  # sibling benefit lines added
    sibling_unread: (
        int  # families of two or more charged children with a birthday not known: no sibling benefit
    )
    owed: int  # the rupees added by this run, benefits taken off


def raise_year(
    conn: db.Conn, year_label: str, *, by: str, dry_run: bool = False, family: db.Id | None = None
) -> Counts:
    """Charge the school's children for `year_label`, in one transaction (`with conn.transaction()`; rolled back when
    `dry_run`, after the counts are read; only that `family`'s children when given). The school is `tenant.slug = db.tenant_slug()`; `raised_on` is
    `settings.school_today(conn)`. No `academic_year` of that label: RuntimeError("no school year 2027-28: run
    engine family import first").

    1. Each child: `plan.schedule(plan, year_programme.grade_code, .intake, .joined_on, raised_on)`. A child with a
       live instalment line in this plan (a `kind = 'instalment'` row no `reverses` points at) is `already`: skip it.
       Insert each line as `fee_charge` (plan, family, child, kind, label, amount, due_on, instalment_seq or
       one_time_code, recorded_by = `by`); a one-time line uses `on conflict do nothing` (charged once, ever).
    2. The sibling benefit (ADR 0142: the younger child; ADR 0144: every child but the eldest): per family, the
       children charged in this plan (now or before). Two or more: each one's birthday from
       `select pii.child_birthday(%s, %s)` (child, `by`), never `pii.child`. Any birthday None → no benefit in that
       family, `sibling_unread += 1`. Else order by (birthday, child id); every child but the first gets one line,
       unless it has a live sibling line: kind 'benefit', benefit 'sibling', label 'Sibling benefit', amount
       `-min(plan.benefit(annual fee, plan.sibling_percent), plan.benefit_cap)` where the annual fee is
       `plan.annual_fee(plan, grade, joined_on)`, due the `due_on` of that child's last instalment line.
    3. Print nothing; no name, birthday or amount of a child in a log."""
    t = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    fp = plan.load(conn, t, year_label)
    if conn.execute("select 1 from fee_plan where id = %s and rules = 'copied'", (fp.id,)).fetchone():
        raise RuntimeError(
            f"{year_label} is a copied year: its charges are copied from the office's sheet (ADR 0158)"
        )
    year = conn.execute(
        "select id from academic_year where tenant_id = %s and label = %s", (t, year_label)
    ).fetchone()
    if year is None:
        raise RuntimeError(f"no school year {year_label}: run engine family import first")
    raised_on = settings.school_today(conn)
    counts = Counts(
        children=0,
        charged=0,
        already=0,
        no_band=0,
        no_family=0,
        lines=0,
        siblings=0,
        sibling_unread=0,
        owed=0,
    )
    with conn.transaction() as tx:
        families = _charge_children(conn, t, fp, year["id"], raised_on, by, counts, family)
        for family, kids in families.items():
            _sibling_benefit(conn, t, fp, family, kids, by, counts)
        if dry_run:
            raise psycopg.Rollback(tx)
    return counts


Kid = tuple[Any, Decimal]  # a child charged in this plan, and their annual fee


def _charge_children(
    conn: db.Conn,
    t: db.Id,
    fp: plan.Plan,
    year_id: db.Id,
    raised_on: date,
    by: str,
    counts: Counts,
    only: db.Id | None = None,
) -> dict[Any, list[Kid]]:
    """Charge each child who has no live instalment line; the children charged in the plan by family, now or before."""
    rows = conn.execute(
        "select yp.child_id, yp.grade_code, yp.intake, yp.joined_on, fc.family_id from year_programme yp"
        " join child c on c.id = yp.child_id and c.active"
        " left join family_child fc on fc.child_id = yp.child_id"
        " where yp.tenant_id = %s and yp.academic_year_id = %s and (%s::uuid is null or fc.family_id = %s)"
        " order by yp.child_id",
        (t, year_id, only, only),
    ).fetchall()
    counts["children"] = len(rows)
    families: dict[Any, list[Kid]] = {}
    for r in rows:
        fee = plan.annual_fee(fp, r["grade_code"], r["joined_on"])
        if r["family_id"] is None:
            counts["no_family"] += 1
        elif fee is None:
            counts["no_band"] += int(
                r["grade_code"] is not None
            )  # a daycare-only child has no grade and no fee here
        else:
            families.setdefault(r["family_id"], []).append((r["child_id"], fee))
            if _has_instalment(conn, fp, r["child_id"]):
                counts["already"] += 1
            else:
                counts["charged"] += 1
                for line in plan.schedule(fp, r["grade_code"], r["intake"], r["joined_on"], raised_on):
                    _insert(conn, t, fp, r["family_id"], r["child_id"], line, by, counts)
    return families


def _has_instalment(conn: db.Conn, fp: plan.Plan, child: db.Id) -> bool:
    return bool(
        conn.execute(
            "select 1 from fee_charge c where c.plan_id = %s and c.child_id = %s and c.kind = 'instalment'"
            + LIVE,
            (fp.id, child),
        ).fetchone()
    )


def _insert(
    conn: db.Conn,
    t: db.Id,
    fp: plan.Plan,
    family: db.Id,
    child: db.Id,
    line: plan.Line,
    by: str,
    counts: Counts,
) -> None:
    done = conn.execute(
        "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, label, amount, due_on,"
        " instalment_seq, one_time_code, recorded_by) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"
        " on conflict (plan_id, child_id, one_time_code) where kind = 'one_time' do nothing",
        (t, fp.id, family, child, line.kind, line.label, line.amount, line.due_on)
        + (line.instalment_seq, line.one_time_code, by),
    )
    if done.rowcount:
        counts["lines"] += 1
        counts["owed"] += int(line.amount)


def _sibling_amount(fp: plan.Plan, fee: Decimal) -> Decimal:
    return min(plan.benefit(fee, fp.sibling_percent), fp.benefit_cap)


def _birthdays(conn: db.Conn, kids: list[Kid], actor: str) -> dict[Any, date] | None:
    """Each child's birthday through `pii.child_birthday`; None when any one is not known."""
    got = {k[0]: db.one(conn, "select pii.child_birthday(%s, %s) as b", (k[0], actor))["b"] for k in kids}
    return None if any(b is None for b in got.values()) else got


def _sibling_benefit(
    conn: db.Conn, t: db.Id, fp: plan.Plan, family: Any, kids: list[Kid], by: str, counts: Counts
) -> None:
    if len(kids) < 2:
        return
    born = _birthdays(conn, kids, by)
    if born is None:
        counts["sibling_unread"] += 1
        return
    for child, fee in sorted(kids, key=lambda k: (born[k[0]], str(k[0])))[1:]:
        # an agreed fee is the child's whole fee: no sibling benefit on top (ADR 0228)
        if _live_sibling(conn, fp, child) or agreed(conn, fp.id, child):
            continue
        row = db.one(
            conn,
            "select max(c.due_on) as due_on from fee_charge c where c.plan_id = %s and c.child_id = %s"
            " and c.kind = 'instalment'" + LIVE,
            (fp.id, child),
        )
        amount = -_sibling_amount(fp, fee)
        conn.execute(
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, benefit, label, amount, due_on,"
            " recorded_by) values (%s, %s, %s, %s, 'benefit', 'sibling', 'Sibling benefit', %s, %s, %s)",
            (t, fp.id, family, child, amount, row["due_on"], by),
        )
        counts["siblings"] += 1
        counts["lines"] += 1
        counts["owed"] += int(amount)


def agreed(conn: db.Conn, plan_id: db.Id, child: db.Id) -> bool:
    """Whether the child's year in this plan has an agreed fee (ADR 0228): its instalments were set by hand, so the
    school's grade price, the sibling benefit and a reprice no longer apply to it."""
    return bool(
        conn.execute(
            "select 1 from fee_agreement a where a.plan_id = %s and a.child_id = %s", (plan_id, child)
        ).fetchone()
    )


def _live_sibling(conn: db.Conn, fp: plan.Plan, child: db.Id) -> bool:
    return bool(
        conn.execute(
            "select 1 from fee_charge c where c.plan_id = %s and c.child_id = %s and c.benefit = 'sibling'"
            + LIVE,
            (fp.id, child),
        ).fetchone()
    )


def check_one_time(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 3: every NEW child charged in a plan has each of the plan's one-time fees exactly once, and no
    CONTINUING child has one. → `PASS one-time-once: <n> new joiners charged once each, 0 continuing charged` or FAIL
    with the counts that break it."""
    rows, plans = _charged(conn, tenant)
    got: dict[tuple[str, str], list[str]] = {}
    for r in conn.execute(
        "select c.plan_id, c.child_id, c.one_time_code from fee_charge c where c.tenant_id = %s"
        " and c.kind = 'one_time'" + COMPUTED + LIVE,
        (tenant,),
    ):
        got.setdefault((str(r["plan_id"]), str(r["child_id"])), []).append(r["one_time_code"])
    new = [r for r in rows if r["intake"] == plan.NEW]
    wrong = 0
    for r in rows:
        want = [o.code for o in plans[r["year_label"]].one_time] if r["intake"] == plan.NEW else []
        wrong += sorted(got.get((str(r["plan_id"]), str(r["child_id"])), [])) != sorted(want)
    if wrong:
        return (
            False,
            f"FAIL one-time-once: {wrong} of {len(rows)} charged children without exactly their one-time fees",
        )
    return True, f"PASS one-time-once: {len(new)} new joiners charged once each, 0 continuing charged"


def check_sibling(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 4: in every family of two or more charged children whose birthdays are known (read through
    `pii.child_birthday`, actor 'engine fees check'), every child but the eldest has one live sibling line equal to
    `-min(benefit(annual fee, sibling_percent), benefit_cap)`, and no other child (eldest, only child, unread family) has one. → `PASS sibling-younger: <n>
    families, <m> younger children, <u> families with a birthday not known` or FAIL with the counts."""
    rows, plans = _charged(conn, tenant)
    sibling: dict[tuple[str, str], list[Decimal]] = {}
    for r in conn.execute(
        "select c.plan_id, c.child_id, c.amount from fee_charge c where c.tenant_id = %s"
        " and c.benefit = 'sibling'" + COMPUTED + LIVE,
        (tenant,),
    ):
        sibling.setdefault((str(r["plan_id"]), str(r["child_id"])), []).append(r["amount"])
    by_family: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for r in rows:
        by_family.setdefault((str(r["plan_id"]), str(r["family_id"])), []).append(r)
    families = younger = unread = wrong = 0
    allowed: set[tuple[str, str]] = set()
    for (pid, _), kids in by_family.items():
        if len(kids) < 2:
            continue
        born = _birthdays(conn, [(k["child_id"], Decimal(0)) for k in kids], "engine fees check")
        if born is None:
            unread += 1
            continue
        families += 1
        order = sorted(kids, key=lambda k, b=born: (b[k["child_id"]], str(k["child_id"])))
        for k in order[1:]:
            younger += 1
            allowed.add((pid, str(k["child_id"])))
            fp = plans[k["year_label"]]
            want = -_sibling_amount(fp, plan.annual_fee(fp, k["grade_code"], k["joined_on"]) or Decimal(0))
            # a child with an agreed fee has no sibling line (ADR 0228)
            wrong += sibling.get((pid, str(k["child_id"])), []) != ([] if k["agreed"] else [want])
    wrong += sum(bool(v) for key, v in sibling.items() if key not in allowed)
    if wrong:
        return False, f"FAIL sibling-younger: {wrong} children wrong in {families} families"
    return (
        True,
        f"PASS sibling-younger: {families} families, {younger} younger children, {unread} families with a birthday not known",
    )


def check_cap(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 6: for every child and plan, the live sibling and pay-in-full lines together never pass the
    plan's `benefit_cap`. → `PASS benefit-cap: <n> children with a benefit, none over <cap>` or FAIL with the count."""
    rows = conn.execute(
        "select -sum(c.amount) as given, max(p.benefit_cap) as cap from fee_charge c join fee_plan p on p.id = c.plan_id"
        " where c.tenant_id = %s and c.kind = 'benefit' and c.benefit in ('sibling', 'pay_in_full')"
        + COMPUTED
        + LIVE
        + " group by c.plan_id, c.child_id",
        (tenant,),
    ).fetchall()
    over = sum(r["given"] > r["cap"] for r in rows)
    cap = int(max((r["cap"] for r in rows), default=0))
    if over:
        return False, f"FAIL benefit-cap: {over} of {len(rows)} children with a benefit are over the cap"
    return True, f"PASS benefit-cap: {len(rows)} children with a benefit, none over {cap}"


def check_part_year(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 7: every charged child who joined part-way (`starts_on < joined_on <= ends_on`) has live
    instalment lines that add up to `plan.annual_fee(...)` for the month of joining. → `PASS part-year: <n> children
    joined part-way, each charged for the months left` or FAIL with the count."""
    rows, plans = _charged(conn, tenant)
    part = [
        r
        for r in rows
        if r["joined_on"]
        and not r["agreed"]  # an agreed fee replaces the months-left price (ADR 0228)
        and plans[r["year_label"]].starts_on < r["joined_on"] <= plans[r["year_label"]].ends_on
    ]
    wrong = sum(
        r["paid"] != plan.annual_fee(plans[r["year_label"]], r["grade_code"], r["joined_on"]) for r in part
    )
    if wrong:
        return (
            False,
            f"FAIL part-year: {wrong} of {len(part)} children joined part-way are not charged for the months left",
        )
    return True, f"PASS part-year: {len(part)} children joined part-way, each charged for the months left"


def _charged(conn: db.Conn, tenant: db.Id) -> tuple[list[dict[str, Any]], dict[str, plan.Plan]]:
    """Every child with a live instalment line, with their programme, and what those lines add up to; the plans by year."""
    rows = conn.execute(
        "select c.plan_id, p.year_label, c.child_id, c.family_id, yp.grade_code, yp.intake, yp.joined_on,"
        " sum(c.amount) as paid,"
        " exists (select 1 from fee_agreement a where a.plan_id = c.plan_id and a.child_id = c.child_id) as agreed"
        " from fee_charge c join fee_plan p on p.id = c.plan_id"
        " join academic_year ay on ay.tenant_id = p.tenant_id and ay.label = p.year_label"
        " join year_programme yp on yp.academic_year_id = ay.id and yp.child_id = c.child_id"
        " where c.tenant_id = %s and c.kind = 'instalment'"
        + COMPUTED
        + LIVE
        + " group by c.plan_id, p.year_label, c.child_id, c.family_id, yp.grade_code, yp.intake, yp.joined_on"
        " order by c.child_id",
        (tenant,),
    ).fetchall()
    plans = {y: plan.load(conn, tenant, y) for y in {r["year_label"] for r in rows}}
    return rows, plans


def raise_admitted(conn: db.Conn, family: db.Id, child: db.Id, *, by: str) -> list[str]:
    """An admitted child's family charged at the handover (ADR 0230): `raise_year(label, family=family)` for each year
    the child is placed in whose plan the school computes. A copied year (ADR 0158) is the office's sheet and is left
    alone. Idempotent, as `raise_year` is. → the year labels raised."""
    labels = [
        r["label"]
        for r in conn.execute(
            "select distinct y.label from year_programme yp join academic_year y on y.id = yp.academic_year_id"
            " join fee_plan p on p.tenant_id = y.tenant_id and p.year_label = y.label and p.rules = 'computed'"
            " where yp.child_id = %s order by y.label",
            (child,),
        ).fetchall()
    ]
    for label in labels:
        raise_year(conn, label, by=by, family=family)
    return labels
