import { sql } from "@/lib/db";
import { school, today } from "@/lib/queries-coordinator";
import { sendTo } from "../receipts/data";

// One family's fee account (School-OS F2, SO-fees, ADR 0144). Owed, paid and balance of the year shown are read from the view `fee_year_account` (ADR 0161: a payment clears the oldest charge
// first, across years) and never worked out here; a child's name only through `pii.read_child`, which logs who asked. Nothing here writes: the writes are actions.ts.

export type Line = {
  id: string; child: string; childId: string | null; code: string | null; grade: string | null; label: string; dueOn: string; amount: number; kind: string; benefit: string | null;
  reverses: string | null; note: string | null; reversedBy: string | null; reversedNote: string | null;
};
export type Pay = {
  id: string; paidOn: string; route: string; reference: string | null; bank: string | null; amount: number; reverses: string | null; note: string | null;
  event: string | null; reversedBy: string | null; reversedNote: string | null; receipt: string | null; forYear: string | null;
  /** another standing payment with the same reference (ADR 0185 item 14): a warning, not a refusal */
  twin: Twin | null;
};
export type Twin = { last: string | null; amount: number; on: string };

/** The first other standing payment (not a reversal, not reversed, not brought forward) whose reference, trimmed and in any case, is
 *  this one's; nothing for a reversal, a reversed or a brought-forward payment, or one with no reference. `p` and `r` (its reversal). */
export const twinJoin = () => sql`
    left join lateral (
      select (select pp.last_name from parent pa join pii.parent pp on pp.parent_id = pa.id where pa.family_id = o.family_id order by pa.created_at, pa.id limit 1) as last,
             o.amount::float8 as amount, o.paid_on::text as on
      from fee_payment o
      where o.tenant_id = p.tenant_id and o.id <> p.id and o.reverses is null and o.route <> 'brought_forward'
        and upper(btrim(o.reference)) = upper(btrim(p.reference))
        and not exists (select 1 from fee_payment x where x.reverses = o.id)
      order by o.created_at, o.id limit 1
    ) t on p.reverses is null and p.route <> 'brought_forward' and btrim(coalesce(p.reference, '')) <> ''
         and not exists (select 1 from fee_payment x where x.reverses = p.id)`;
export const twinOf = (t: { twinLast: string | null; twinAmount: number | null; twinOn: string | null }): Twin | null =>
  t.twinOn ? { last: t.twinLast, amount: Number(t.twinAmount), on: t.twinOn } : null;
export type Account = {
  last: string; year: string; owed: number; paid: number; balance: number; today: string;
  charges: Line[]; payments: Pay[]; overdue: number; since: string | null; cum: Map<string, number>;
  plans: string[]; checks: Check[]; send: Awaited<ReturnType<typeof sendTo>>; elsewhere: { year: string; balance: number }[];
};
export type Check = { id: string; child: string; childId: string; reason: string; raisedAt: string; year: string };

/** One family's account for the plan asked for (`year`), else the plan of its oldest open check, else the newest; null when the family is not this school's. */
export async function oneAccount(id: string, actor: string, year?: string): Promise<Account | null> {
  // the reads that need no year run together (17 Dec: the drawer waited on ten reads one after another)
  const [[f], plans, checks, [who], payments, send] = await Promise.all([
    sql<{ id: string }[]>`select id::text from family where id = ${id} and tenant_id = ${school()}`,
    sql<{ id: string; year: string }[]>`select id::text, year_label as year from fee_plan where tenant_id = ${school()} order by starts_on desc`,
    sql<Check[]>`
    select k.id::text, n.first_name as child, k.child_id::text as "childId", k.reason, k.raised_at::text as "raisedAt", p.year_label as year
    from fee_check k join fee_plan p on p.id = k.plan_id cross join lateral pii.read_child(k.child_id, ${actor}) n
    where k.family_id = ${id} and k.tenant_id = ${school()} and k.settled_at is null
    order by k.raised_at, k.id`,
    sql<{ last: string | null }[]>`
    select (select pp.last_name from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = ${id} order by p.created_at, p.id limit 1) as last`,
    sql<(Omit<Pay, "twin"> & { twinLast: string | null; twinAmount: number | null; twinOn: string | null })[]>`
    select p.id::text, p.paid_on::text as "paidOn", p.route, p.reference, p.bank, p.amount::float8 as amount, p.reverses::text, p.note,
           e.event, r.id::text as "reversedBy", r.note as "reversedNote",
           coalesce(p.receipt_no, (select x.receipt_no from fee_receipt_earlier x where x.payment_id = p.id)) as receipt, y.year_label as "forYear",
           t.last as "twinLast", t.amount as "twinAmount", t.on as "twinOn"
    from fee_payment p
    left join fee_cheque_event e on e.payment_id = p.id
    left join fee_payment r on r.reverses = p.id
    left join fee_plan y on y.id = p.plan_id
    ${twinJoin()}
    where p.family_id = ${id} and p.tenant_id = ${school()}
    order by p.paid_on, p.created_at, p.id`,
    sendTo(id),
  ]);
  if (!f) return null;
  const plan = plans.find((p) => p.year === year) ?? plans.find((p) => p.year === checks[0]?.year) ?? plans[0];
  const [[acc], charges, elsewhere, steps] = await Promise.all([
    sql<{ owed: string; paid: string; balance: string; today: string }[]>`
    select coalesce(y.owed, 0)::text as owed, coalesce(y.paid, 0)::text as paid, coalesce(y.balance, 0)::text as balance, ${today()}::text as today
    from (select 1) one left join fee_year_account y on y.family_id = ${id} and y.tenant_id = ${school()} and y.plan_id = ${plan?.id ?? null}::uuid`,
    sql<Line[]>`
    with kids as (
      select fc.child_id, n.first_name from family_child fc cross join lateral pii.read_child(fc.child_id, ${actor}) n
      where fc.family_id = ${id} and fc.tenant_id = ${school()}
    )
    select c.id::text, coalesce(k.first_name, '') as child, c.child_id::text as "childId", g.code, g.name as grade, c.label, c.due_on::text as "dueOn", c.amount::float8 as amount, c.kind, c.benefit,
           c.reverses::text, c.note, r.id::text as "reversedBy", r.note as "reversedNote"
    from fee_charge c
    left join kids k on k.child_id = c.child_id
    left join fee_plan p on p.id = c.plan_id
    left join academic_year y on y.tenant_id = p.tenant_id and y.label = p.year_label
    left join year_programme yp on yp.child_id = c.child_id and yp.academic_year_id = y.id
    left join grade g on g.tenant_id = yp.tenant_id and g.code = yp.grade_code
    left join fee_charge r on r.reverses = c.id
    where c.family_id = ${id} and c.tenant_id = ${school()} and c.plan_id = ${plan?.id ?? null}::uuid
    order by k.first_name nulls last, c.due_on, c.created_at, c.id`,
    sql<{ year: string; balance: number }[]>`
    select p.year_label as year, y.balance::float8 as balance from fee_year_account y join fee_plan p on p.id = y.plan_id
    where y.family_id = ${id} and y.tenant_id = ${school()} and y.plan_id is distinct from ${plan?.id ?? null}::uuid and y.balance > 0 order by p.starts_on desc`,
    sql<{ d: string; amount: number; paid: number }[]>`
    select due_on::text as d, amount::float8 as amount, paid::float8 as paid from fee_due_step
    where family_id = ${id} and tenant_id = ${school()} and plan_id = ${plan?.id ?? null}::uuid order by due_on`,
  ]);
  // cum: what this year's steps add up to by each due date; overdue: what is left unpaid on the steps due by today; since: the first such date
  const day = acc?.today ?? "";
  let run = 0;
  const cum = new Map(steps.map((r) => [r.d, (run += r.amount)] as const));
  const late = steps.filter((r) => r.d <= day && r.amount > r.paid);
  const paid = Number(acc?.paid ?? 0);
  return {
    last: who?.last ?? "", year: plan?.year ?? "", owed: Number(acc?.owed ?? 0), paid, balance: Number(acc?.balance ?? 0), today: day,
    charges, payments: payments.map(({ twinLast, twinAmount, twinOn, ...p }) => ({ ...p, twin: twinOf({ twinLast, twinAmount, twinOn }) })), overdue: late.reduce((t, r) => t + Math.max(0, r.amount - r.paid), 0), since: late[0]?.d ?? null, cum, plans: plans.map((p) => p.year), checks, send, elsewhere,
  };
}

/** One agreed fee of a child's year (ADR 0228), newest first: the school's fee it replaced, the agreed fee, why, who and when. */
export type Agreement = { id: string; childId: string; schoolFee: number; agreedFee: number; reason: string; setBy: string; at: string; current: boolean };
/** The family's agreed fees in `year`, and whether that year is one the school computes (only such a year takes one). */
export async function agreements(family: string, year: string): Promise<{ computed: boolean; list: Agreement[] }> {
  const [p] = await sql<{ id: string; computed: boolean }[]>`select id::text, rules = 'computed' as computed from fee_plan where tenant_id = ${school()} and year_label = ${year}`;
  if (!p) return { computed: false, list: [] };
  const list = await sql<Agreement[]>`
    select a.id::text, a.child_id::text as "childId", a.school_fee::float8 as "schoolFee", a.agreed_fee::float8 as "agreedFee", a.reason, a.set_by as "setBy",
           a.created_at::text as at, not exists (select 1 from fee_agreement n where n.supersedes = a.id) as current
    from fee_agreement a where a.family_id = ${family} and a.tenant_id = ${school()} and a.plan_id = ${p.id}
    order by a.created_at desc, a.id`;
  return { computed: p.computed, list };
}
