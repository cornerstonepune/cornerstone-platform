"""Payments: the pay-in-full benefit, and the checks of a family's account, reversals and cheques (ADR 0144).

The office records payments on the website (SO-fee-desk, SO-fees) as new `fee_payment` rows. The database itself keeps
money from being edited (migration 20270226090000): no row of `fee_charge`, `fee_payment` or `fee_cheque_event` is ever
updated or deleted; a reversal is the exact opposite of one line, once; a bounced cheque writes its own reversal. A
payment "stands" when it is not a reversal and no reversal points at it."""

from datetime import date
from decimal import Decimal
from typing import Any, LiteralString, TypedDict

import psycopg

from engine.core import db
from engine.fees import plan

PAY_IN_FULL = "pay_in_full"
# a live charge (alias c) is not a reversal and not reversed; a standing payment (alias p) likewise
_LIVE: LiteralString = (
    "c.kind <> 'reversal' and not exists (select 1 from fee_charge r where r.reverses = c.id)"
)
_STANDING: LiteralString = (
    "p.reverses is null and not exists (select 1 from fee_payment r where r.reverses = p.id)"
)
_CHARGED: LiteralString = (
    "exists (select 1 from fee_charge c where c.family_id = a.family_id and " + _LIVE + ")"
)


class Counts(TypedDict):
    families: int  # families with live charges in the plan
    granted: int  # families given the pay-in-full benefit by this run
    already: int  # families that had it
    not_paid: int  # families whose standing payments by the 1st instalment's date fall short
    lines: int  # benefit lines added


def pay_in_full(conn: db.Conn, year_label: str, *, by: str, dry_run: bool = False) -> Counts:
    """The pay-in-full benefit (sheet: "5% off if the 1st and 2nd instalments are paid together"; ADR 0142: the whole
    year paid by the 1st instalment's due date). Run by the office after that date; one transaction, rolled back when
    `dry_run`. `due1` = the `due_on` of the plan's first share instalment (lowest `seq` with a `share`).

    Per family with live charges in the plan (a live line: not a reversal, and no reversal points at it):
    - a family with a live pay-in-full line is `already`;
    - each charged child's `pif` = `capped(cap, sibling, benefit(annual fee, pay_in_full_percent))[1]`, where `sibling`
      is minus the child's live sibling line (0 when none);
    - the family qualifies when the sum of its standing payments with `paid_on <= due1`, less the `fee_due_step`
      amounts of its steps in other plans with `due_on <= due1` (a payment clears the oldest charge first, across
      years: ADR 0161), is at least the sum of its live charges in the plan minus the sum of the `pif`s;
    - qualifying: one line per child with `pif > 0`: kind 'benefit', benefit 'pay_in_full', label 'Pay-in-full
      benefit', amount `-pif`, due `due1`, recorded_by `by`. Else `not_paid += 1`.
    Prints nothing."""
    tenant = db.one(conn, "select id from tenant where slug = %s", (db.tenant_slug(),))["id"]
    p = plan.load(conn, tenant, year_label)
    if conn.execute("select 1 from fee_plan where id = %s and rules = 'copied'", (p.id,)).fetchone():
        raise RuntimeError(
            f"{year_label} is a copied year: its charges are copied from the office's sheet (ADR 0158)"
        )
    due1 = _due1(p)
    counts = Counts(families=0, granted=0, already=0, not_paid=0, lines=0)
    with conn.transaction() as tx:
        families = conn.execute(
            "select distinct c.family_id from fee_charge c where c.plan_id = %s and " + _LIVE + " order by 1",
            (p.id,),
        ).fetchall()
        for f in families:
            _family(conn, p, due1, tenant, f["family_id"], by, counts)
        if dry_run:
            raise psycopg.Rollback(tx)
    return counts


def _due1(p: plan.Plan) -> date:
    return min(i.due_on for i in sorted(p.instalments, key=lambda i: i.seq) if i.share is not None)


def _family(
    conn: db.Conn, p: plan.Plan, due1: date, tenant: db.Id, family: db.Id, by: str, counts: Counts
) -> None:
    counts["families"] += 1
    if _count(
        conn,
        "select count(*) as n from fee_charge c where c.plan_id = %s and c.family_id = %s and c.benefit = %s and "
        + _LIVE,
        (p.id, family, PAY_IN_FULL),
    ):
        counts["already"] += 1
        return
    pifs = _pifs(conn, p, family)
    charged = db.one(
        conn,
        "select coalesce(sum(c.amount), 0) as n from fee_charge c where c.plan_id = %s and c.family_id = %s and "
        + _LIVE,
        (p.id, family),
    )["n"]
    paid = _paid_by(conn, family, due1, p.id)
    if paid < charged - sum(pifs.values(), Decimal(0)):
        counts["not_paid"] += 1
        return
    lines = {child: amount for child, amount in pifs.items() if amount > 0}
    for child, amount in lines.items():
        conn.execute(
            "insert into fee_charge (tenant_id, plan_id, family_id, child_id, kind, benefit, label, amount, due_on,"
            " recorded_by) values (%s, %s, %s, %s, 'benefit', %s, 'Pay-in-full benefit', %s, %s, %s)",
            (tenant, p.id, family, child, PAY_IN_FULL, -amount, due1, by),
        )
    counts["granted"] += 1 if lines else 0
    counts["lines"] += len(lines)


def _pifs(conn: db.Conn, p: plan.Plan, family: db.Id) -> dict[db.Id, Decimal]:
    """Each charged child's pay-in-full benefit, held to the cap after their sibling line."""
    kids = conn.execute(
        "select c.child_id, y.grade_code, y.joined_on,"
        " coalesce(-sum(c.amount) filter (where c.benefit = 'sibling'), 0) as sibling"
        " from fee_charge c join year_programme y on y.child_id = c.child_id and y.tenant_id = c.tenant_id"
        " join academic_year a on a.id = y.academic_year_id"
        " where c.plan_id = %s and c.family_id = %s and c.child_id is not null and a.label = %s and "
        + _LIVE
        + " group by c.child_id, y.grade_code, y.joined_on order by c.child_id",
        (p.id, family, p.year_label),
    ).fetchall()
    out: dict[db.Id, Decimal] = {}
    for k in kids:
        fee = plan.annual_fee(p, k["grade_code"], k["joined_on"])
        if fee is not None:
            out[k["child_id"]] = plan.capped(
                p.benefit_cap, k["sibling"], plan.benefit(fee, p.pay_in_full_percent)
            )[1]
    return out


def _paid_by(conn: db.Conn, family: db.Id, due1: date, plan_id: db.Id) -> Decimal:
    """The family's standing payments dated on or before `due1`, less what its steps in other plans due on or before
    `due1` need first (ADR 0161)."""
    return db.one(
        conn,
        "select coalesce(sum(p.amount), 0) - (select coalesce(sum(s.amount), 0) from fee_due_step s"
        " where s.family_id = %s and s.plan_id <> %s and s.due_on <= %s) as n"
        " from fee_payment p where p.family_id = %s and p.paid_on <= %s and " + _STANDING,
        (family, plan_id, due1, family, due1),
    )["n"]


def _count(conn: db.Conn, query: LiteralString, params: tuple[Any, ...]) -> int:
    return db.one(conn, query, params)["n"]


def check_balance(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 1: every family with a child charged in a plan has a `fee_account` row, and for every row
    `balance = owed - paid`, `owed` = the sum of its `fee_charge` amounts and `paid` = the sum of its `fee_payment`
    amounts (recomputed here from the two tables, not taken from the view). → `PASS account-balance: <n> families, owed
    <rupees>, paid <rupees>, balance <rupees>` or FAIL with the families that disagree (by count, never a name)."""
    row = db.one(
        conn,
        "select count(*) as n, count(*) filter (where a.owed <> o.n or a.paid <> p.n or a.balance <> o.n - p.n) as bad,"
        " coalesce(sum(o.n), 0) as owed, coalesce(sum(p.n), 0) as paid"
        " from fee_account a"
        " cross join lateral (select coalesce(sum(amount), 0) as n from fee_charge where family_id = a.family_id) o"
        " cross join lateral (select coalesce(sum(amount), 0) as n from fee_payment where family_id = a.family_id) p"
        " where a.tenant_id = %s and " + _CHARGED,
        (tenant,),
    )
    if row["bad"]:
        return (
            False,
            f"FAIL account-balance: {row['bad']} of {row['n']} families disagree with their charges and payments",
        )
    owed, paid = int(row["owed"]), int(row["paid"])
    return True, f"PASS account-balance: {row['n']} families, owed {owed}, paid {paid}, balance {owed - paid}"


def check_never_changed(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 8: the append-only triggers `fee_charge_append_only` and `fee_payment_append_only` are in place
    (`pg_trigger`), neither `app_web` nor `app_engine` may UPDATE or DELETE either table (`has_table_privilege`), and
    every reversal is the exact opposite of the one line it names, of the same family. → `PASS payments-never-changed:
    <n> payments, <r> reversed by a new line, none edited` or FAIL saying which part broke."""
    broke: list[str] = []
    triggers = _count(
        conn,
        "select count(*) as n from pg_trigger where tgname in ('fee_charge_append_only', 'fee_payment_append_only')"
        " and not tgisinternal",
        (),
    )
    if triggers != 2:
        broke.append(f"{triggers} of 2 append-only triggers")
    for role in ("app_web", "app_engine"):
        if _count(conn, "select count(*) as n from pg_roles where rolname = %s", (role,)) and any(
            db.one(conn, "select has_table_privilege(%s, %s, %s) as n", (role, f"public.{t}", right))["n"]
            for t in ("fee_charge", "fee_payment")
            for right in ("UPDATE", "DELETE")
        ):
            broke.append(f"{role} can edit money rows")
    off = _count(
        conn,
        "select count(*) as n from fee_charge r join fee_charge o on o.id = r.reverses where"
        " r.amount <> -o.amount or r.family_id <> o.family_id",
        (),
    ) + _count(
        conn,
        "select count(*) as n from fee_payment r join fee_payment o on o.id = r.reverses where"
        " r.amount <> -o.amount or r.family_id <> o.family_id",
        (),
    )
    if off:
        broke.append(f"{off} reversals are not the exact opposite")
    if broke:
        return False, "FAIL payments-never-changed: " + "; ".join(broke)
    row = db.one(
        conn,
        "select count(*) filter (where reverses is null) as n, count(reverses) as r from fee_payment where tenant_id = %s",
        (tenant,),
    )
    return (
        True,
        f"PASS payments-never-changed: {row['n']} payments, {row['r']} reversed by a new line, none edited",
    )


def check_cheques(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 10: every bounced cheque (`fee_cheque_event.event = 'bounced'`) has exactly one reversal of its
    payment (amount = minus the cheque's), and every cheque payment has at most one event. → `PASS cheques: <n>
    recorded, <c> cleared, <b> bounced and back on the balance, <w> waiting` or FAIL with the count."""
    row = db.one(
        conn,
        "select count(*) as n,"
        " count(*) filter (where e.event = 'cleared') as cleared,"
        " count(*) filter (where e.event = 'bounced') as bounced,"
        " count(*) filter (where e.id is null) as waiting,"
        " count(*) filter (where e.event = 'bounced' and (select count(*) from fee_payment r"
        "   where r.reverses = p.id and r.amount = -p.amount) <> 1) as bad,"
        " count(*) filter (where (select count(*) from fee_cheque_event x where x.payment_id = p.id) > 1) as many"
        " from fee_payment p left join fee_cheque_event e on e.payment_id = p.id"
        " where p.tenant_id = %s and p.route = 'cheque' and p.reverses is null",
        (tenant,),
    )
    if row["bad"] or row["many"]:
        return (
            False,
            f"FAIL cheques: {row['bad'] + row['many']} of {row['n']} cheques have no single reversal or too many events",
        )
    return True, (
        f"PASS cheques: {row['n']} recorded, {row['cleared']} cleared, {row['bounced']} bounced and back on the"
        f" balance, {row['waiting']} waiting"
    )


def check_pay_in_full(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """Scoreboard line 5: every live pay-in-full line is at most `benefit(annual fee, pay_in_full_percent)` of its child,
    and its family's standing payments dated on or before `due1`, less its other plans' steps due on or before `due1`
    (oldest charge first across years, ADR 0161), cover all its live charges in the plan (the benefit included). → `PASS pay-in-full: <n> families paid in full, each benefit on the annual fee` or FAIL with the count."""
    families, bad = 0, 0
    for plan_row in conn.execute(
        "select year_label from fee_plan where tenant_id = %s and rules = 'computed'", (tenant,)
    ).fetchall():
        p = plan.load(conn, tenant, plan_row["year_label"])
        due1 = _due1(p)
        lines = conn.execute(
            "select c.family_id, c.child_id, -c.amount as amount, y.grade_code, y.joined_on from fee_charge c"
            " left join year_programme y on y.child_id = c.child_id and y.tenant_id = c.tenant_id"
            " and y.academic_year_id = (select id from academic_year where tenant_id = c.tenant_id and label = %s)"
            " where c.plan_id = %s and c.benefit = %s and " + _LIVE,
            (p.year_label, p.id, PAY_IN_FULL),
        ).fetchall()
        for line in lines:
            fee = plan.annual_fee(p, line["grade_code"], line["joined_on"]) if line["grade_code"] else None
            if fee is None or line["amount"] > plan.benefit(fee, p.pay_in_full_percent):
                bad += 1
        for family in {x["family_id"] for x in lines}:
            families += 1
            charged = db.one(
                conn,
                "select coalesce(sum(c.amount), 0) as n from fee_charge c where c.plan_id = %s and c.family_id = %s"
                " and " + _LIVE,
                (p.id, family),
            )["n"]
            bad += _paid_by(conn, family, due1, p.id) < charged
    if bad:
        return (
            False,
            f"FAIL pay-in-full: {bad} benefit lines or families not on the annual fee or not paid in full",
        )
    return True, f"PASS pay-in-full: {families} families paid in full, each benefit on the annual fee"


def check_year_balance(conn: db.Conn, tenant: db.Id) -> tuple[bool, str]:
    """ADR 0161: for every family of the tenant with a charge, the sum of its `fee_year_account.balance` equals its
    `fee_account.balance`, and every `fee_due_step` row that is not the family's last (latest `due_on`) has
    `0 <= paid <= amount`. → `PASS year-balance: <families> families over <family-year rows> years, each year's balance
    from the oldest charge first` or `FAIL year-balance: <n> of <families> families disagree with their years`
    (counts only, never a name)."""
    row = db.one(
        conn,
        "select count(*) as n, coalesce(sum(y.years), 0) as years,"
        " count(*) filter (where y.total <> a.balance or y.bad > 0) as bad"
        " from fee_account a cross join lateral ("
        "  select count(*) as years, coalesce(sum(balance), 0) as total,"
        "   (select count(*) from fee_due_step s where s.family_id = a.family_id"
        "     and s.due_on < (select max(due_on) from fee_due_step where family_id = a.family_id)"
        "     and (s.paid < 0 or s.paid > s.amount)) as bad"
        "  from fee_year_account where family_id = a.family_id) y"
        " where a.tenant_id = %s and " + _CHARGED,
        (tenant,),
    )
    if row["bad"]:
        return False, f"FAIL year-balance: {row['bad']} of {row['n']} families disagree with their years"
    return True, (
        f"PASS year-balance: {row['n']} families over {row['years']} years, "
        "each year's balance from the oldest charge first"
    )
