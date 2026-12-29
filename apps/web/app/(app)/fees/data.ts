import { sql } from "@/lib/db";
import { EngineDown, engineSend } from "@/lib/engine";
import { school, today } from "@/lib/queries-coordinator";
import { sendTo } from "./receipts/data";
import { payFor, twinJoin, twinOf, type Twin } from "./[family]/data";
import { FEE_SERVICES, type FeeService } from "@/lib/fee-services";
import { rs } from "@/lib/money-format";

// Fee desk (School-OS F2, ADR 0144). Owed, paid and balance of the year shown come from the view `fee_year_account`, the dates and what is left of each from
// `fee_due_step` (ADR 0161: a payment clears the oldest charge first, across years). A child's name is read only through `pii.read_child`, a parent's is `pii.parent`.

export type Year = { id: string; label: string; soon: number; rules: string };
export type Status = "overdue" | "soon" | "ok" | "full";
export type Kid = { id: string; name: string; code: string | null; grade: string | null };
export type FeeLine = {
  id: string; held: boolean; first: string | null; last: string | null; kids: Kid[]; status: Status; days: number | null; nextLabel: string | null;
  owed: string; paid: string; balance: string;
  overdue: string; dueSoFar: string; since: string | null; nextOn: string | null; nextAmt: string | null;
  /** the family's newest standing receipt and how many it has; the parent its WhatsApp goes to (mother first, a real mobile);
   *  whether any parent has an email; how the newest was sent so far (Nimish 17 Dec: send a receipt from the Fees list) */
  receipt: string | null; receipts: number; waTo: { id: string; first: string } | null; emailable: boolean; receiptSent: string | null;
  /** what is past its date in the school's other fee years, each year on its own (24 Dec: a family clear for this year read as paid up while its next year's seat fee was late) */
  otherDue: { year: string; amount: number; since: string }[];
  /** the balance and what is late of each service, for a family with more than one (ADR 0296); empty when the list is of one service */
  parts: { service: FeeService; balance: number; overdue: number }[];
};
export type Summary = { families: number; payers: number; owed: string; paid: string; balance: string; late: number; lateSum: string; soon: number; soonSum: string; soonOn: string | null };
export type Option = { id: string; name: string };
/** What the desk is narrowed to (ADR 0176): a grade code, a class id, an overdue age (`AGES`), one service (ADR 0296: every figure is then that
 *  service's alone). Each one empty: not narrowed. */
export type Cut = { grade?: string; klass?: string; age?: string; joining?: "new"; service?: FeeService };
export const AGES = ["30", "60", "90", "90+"] as const;
export const cutOn = (c: Cut) => Boolean(c.grade || c.klass || c.age || c.joining);
export type GradeRow = { code: string | null; name: string; children: number; billed: number; collected: number; overdue: number; ages: [number, number, number, number] };
export type Recorded = { family: string; amount: string; last: string | null; balance: string; receipts: { no: string; amount: number; covers: string | null }[]; paidOn: string; send: Awaited<ReturnType<typeof sendTo>>; twin: Twin | null };

/** The school's fee plan for the year asked for, else the one whose period holds today, else its newest by start. */
export async function newestPlan(year?: string): Promise<Year | null> {
  const [r] = await sql<Year[]>`
    select id::text, year_label as label, due_soon_days as soon, rules from fee_plan where tenant_id = ${school()}
    order by (year_label = ${year ?? ""}) desc, (${today()} between starts_on and ends_on) desc, starts_on desc limit 1`;
  return r ?? null;
}

/** The labels of the school's fee plans, newest first. */
export async function planYears(): Promise<string[]> {
  return (await sql<{ y: string }[]>`select year_label as y from fee_plan where tenant_id = ${school()} order by starts_on desc`).map((r) => r.y);
}

/** How a payment's route reads on screen. */
export const ROUTE: Record<string, string> = { transfer: "Transfer", cheque: "Cheque", cash: "Cash", brought_forward: "Brought forward" };

export { rs };

/** An ISO date as DD-Mon-YYYY. */
export const dmy = (iso: string): string => {
  const [y, m, d] = iso.split("-");
  return `${d}-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]}-${y}`;
};

/** The due dates the desk reads: the whole family's (ADR 0161), or one service's alone (ADR 0296). */
const STEPS = (service?: FeeService) => (service ? sql`(select x.* from fee_service_step x where x.service = ${service})` : sql`fee_due_step`);
/** The year's accounts the same way: owed, paid and balance. A family is in the year with a fee that still stands or money paid; one whose every fee was
 *  taken back is not, the rule `feeRoll` counts by (docs/figures.md, `fees.families`). */
const ACCOUNTS = (service?: FeeService) =>
  service
    ? sql`(select x.tenant_id, x.family_id, x.plan_id, sum(x.amount) as owed, sum(x.paid) as paid, sum(x.amount - x.paid) as balance
           from fee_service_step x where x.service = ${service} group by x.tenant_id, x.family_id, x.plan_id having sum(x.amount) <> 0 or sum(x.paid) <> 0)`
    : sql`(select x.* from fee_year_account x where x.paid <> 0 or exists (
             select 1 from fee_charge c where c.family_id = x.family_id and c.plan_id = x.plan_id and c.kind <> 'reversal'
               and not exists (select 1 from fee_charge t where t.reverses = c.id)))`;

/** One year's account per family, as CTEs `acc` (owed, paid, balance, overdue, due_so_far, since, next_on, next_amt) over the views of ADR 0161. */
const yearAcc = (plan: Year, service?: FeeService) => sql`
  late as (
    select s.family_id, sum(greatest(0, s.amount - s.paid)) as overdue, sum(s.amount) as due_so_far, min(s.due_on) filter (where s.amount > s.paid) as since
    from ${STEPS(service)} s where s.tenant_id = ${school()} and s.plan_id = ${plan.id} and s.due_on <= ${today()} group by s.family_id
  ), acc as (
    select a.family_id, a.owed, a.paid, a.balance, coalesce(l.overdue, 0) as overdue, coalesce(l.due_so_far, 0) as due_so_far, l.since, nx.due_on as next_on, nx.rest as next_amt
    from ${ACCOUNTS(service)} a
    left join late l on l.family_id = a.family_id
    left join lateral (
      select s.due_on, s.amount - s.paid as rest from ${STEPS(service)} s
      where s.family_id = a.family_id and s.plan_id = a.plan_id and s.amount > s.paid order by s.due_on limit 1
    ) nx on true
    where a.tenant_id = ${school()} and a.plan_id = ${plan.id}
  )`;

const cutService = (service?: FeeService) => (service ? sql`and fee_service(c.service, c.care_booking_id, c.club_place_id, c.transport_place_id) = ${service}` : sql``);

/**
 * Each charged child's year (ADR 0176): CTE `ch` = billed, paid and unpaid as the child's shares of the family's steps (ADR 0161: a step's amount, paid and
 * unpaid, shared over the children with a positive net on its date, by that net; a child's net below 0 gets no share; a child whose every line is reversed is not counted), so billed = paid + unpaid; the
 * unpaid of steps due on or before today in total (`ov`) and by age (`o30` 0-30 days late, `o60`, `o90`, `o91`), the child's next unpaid step; with the grade of the child's
 * `year_programme` and the class of its enrolment on the year's first day. `sel` = the children inside the cut, `ova` = their overdue in the age asked for.
 * The sums are of the exact shares.
 */
const kids = (plan: Year, c: Cut) => sql`
  yr as (select id, starts_on from academic_year where tenant_id = ${school()} and label = ${plan.label}),
  cn as (
    select family_id, child_id, due_on, greatest(0, sum(amount)) as p from fee_charge
    where tenant_id = ${school()} and plan_id = ${plan.id} ${c.service ? sql`and fee_service(service, care_booking_id, club_place_id, transport_place_id) = ${c.service}
      and reverses is null and not exists (select 1 from fee_charge x where x.reverses = fee_charge.id)` : sql``} group by family_id, child_id, due_on
  ), stp as (
    select s.family_id, cn.child_id, s.due_on, s.amount * cn.p / n.net as amt, least(s.paid, s.amount) * cn.p / n.net as paid, greatest(0, s.amount - s.paid) * cn.p / n.net as unpaid
    from ${STEPS(c.service)} s
    join (select family_id, due_on, sum(p) as net from cn group by family_id, due_on) n on n.family_id = s.family_id and n.due_on = s.due_on
    join cn on cn.family_id = s.family_id and cn.due_on = s.due_on
    where s.tenant_id = ${school()} and s.plan_id = ${plan.id} and s.amount > 0 and n.net > 0 and cn.p > 0
  ), ch as (
    select b.family_id, b.child_id, b.grade_code, b.intake, b.class_id, coalesce(t.billed, 0) as billed, coalesce(t.paid, 0) as paid, coalesce(t.ov, 0) as ov,
           coalesce(t.o30, 0) as o30, coalesce(t.o60, 0) as o60, coalesce(t.o90, 0) as o90, coalesce(t.o91, 0) as o91, n.next_on, n.next_amt
    from (
      select c.family_id, c.child_id, yp.grade_code, yp.intake,
             (select e.class_id::text from enrolment e join school_class sc on sc.id = e.class_id and sc.academic_year_id = yr.id
              where e.child_id = c.child_id and e.from_date <= yr.starts_on and (e.to_date is null or e.to_date >= yr.starts_on) limit 1) as class_id
      from fee_charge c left join yr on true left join year_programme yp on yp.child_id = c.child_id and yp.academic_year_id = yr.id
      where c.tenant_id = ${school()} and c.plan_id = ${plan.id} ${cutService(c.service)}
      group by c.family_id, c.child_id, yp.grade_code, yp.intake, yr.id, yr.starts_on
      having bool_or(c.kind <> 'reversal' and not exists (select 1 from fee_charge r where r.reverses = c.id))
    ) b
    left join (
      select family_id, child_id, sum(amt) as billed, sum(paid) as paid, sum(unpaid) filter (where due_on <= ${today()}) as ov,
             sum(unpaid) filter (where ${today()} - due_on between 0 and 30) as o30,
             sum(unpaid) filter (where ${today()} - due_on between 31 and 60) as o60, sum(unpaid) filter (where ${today()} - due_on between 61 and 90) as o90,
             sum(unpaid) filter (where ${today()} - due_on > 90) as o91
      from stp group by family_id, child_id
    ) t on t.family_id = b.family_id and t.child_id is not distinct from b.child_id
    left join lateral (select due_on as next_on, unpaid as next_amt from stp where stp.family_id = b.family_id and stp.child_id is not distinct from b.child_id and unpaid > 0 order by due_on limit 1) n on true
  ), sel as (
    select *, case ${c.age ?? ""} when '30' then o30 when '60' then o60 when '90' then o90 when '90+' then o91 else ov end as ova from ch
    where (${c.grade ?? null}::text is null or grade_code = ${c.grade ?? null}) and (${c.klass ?? null}::text is null or class_id = ${c.klass ?? null})
      and (${c.age ?? null}::text is null or case ${c.age ?? ""} when '30' then o30 when '60' then o60 when '90' then o90 else o91 end > 0)
      and (${c.joining ?? null}::text is null or intake = 'new')
  )`;

/** One row per grade with a child charged in the year, in the grade's order, then "No grade" (a child with no programme for the year, charges with no child) when it has money, the year's totals and the credit no step holds (ADR 0176 item 2). */
export async function gradeTable(plan: Year, service?: FeeService): Promise<{ rows: GradeRow[]; credit: number; owed: number; paid: number }> {
  const rows = await sql<{ code: string; name: string; children: number; billed: string; collected: string; overdue: string; a: string; b: string; c: string; d: string }[]>`
    with ${kids(plan, { service })}
    select g.code, coalesce(g.name, 'No grade') as name, count(distinct ch.child_id)::int as children, sum(ch.billed)::text as billed, sum(ch.paid)::text as collected, sum(ch.ov)::text as overdue,
           sum(ch.o30)::text as a, sum(ch.o60)::text as b, sum(ch.o90)::text as c, sum(ch.o91)::text as d
    from ch left join grade g on g.tenant_id = ${school()} and g.code = ch.grade_code group by g.code, g.name, g.ord order by g.ord nulls last`;
  const [{ credit }] = await sql<{ credit: string }[]>`
    select coalesce(sum(greatest(0, paid - amount)), 0)::text as credit from ${STEPS(service)} s where tenant_id = ${school()} and plan_id = ${plan.id}`;
  const [year] = await sql<{ owed: string; paid: string }[]>`
    select coalesce(sum(owed), 0)::text as owed, coalesce(sum(paid), 0)::text as paid from ${ACCOUNTS(service)} a where tenant_id = ${school()} and plan_id = ${plan.id}`;
  return {
    owed: Number(year.owed), paid: Number(year.paid),
    rows: rows.filter((r) => r.code || [r.billed, r.collected, r.overdue].some((v) => Math.round(Number(v)) !== 0)).map((r) => ({ code: r.code, name: r.name, children: r.children, billed: Number(r.billed), collected: Number(r.collected), overdue: Number(r.overdue), ages: [Number(r.a), Number(r.b), Number(r.c), Number(r.d)] })),
    credit: Number(credit),
  };
}

/** The classes of the year (none before its classes are made). */
export async function classOptions(plan: Year): Promise<Option[]> {
  return sql<Option[]>`
    select sc.id::text as id, g.name || ' ' || sc.section as name
    from school_class sc join academic_year y on y.id = sc.academic_year_id and y.label = ${plan.label} join grade g on g.tenant_id = sc.tenant_id and g.code = sc.grade_code
    where sc.tenant_id = ${school()} order by g.ord, sc.section`;
}

/** The plan's totals, who is overdue and who is due within the plan's `due_soon_days`. Reads no name. Narrowed to a grade, class or overdue age, the children's shares. */
export async function feeSummary(plan: Year, cut: Cut = {}): Promise<Summary> {
  if (cutOn(cut)) {
    const [r] = await sql<Summary[]>`
      with ${kids(plan, cut)}, fam as (
        select family_id, sum(billed) as owed, sum(paid) as paid, sum(ov) as ov, sum(ova) as ova, min(next_on) as nx from sel group by family_id
      ), soon as (
        select f.nx, (select sum(s.next_amt) from sel s where s.family_id = f.family_id and s.next_on = f.nx) as amt
        from fam f where f.ov = 0 and f.nx <= ${today()} + ${plan.soon}::int
      )
      select count(*)::int as families, count(*) filter (where paid > 0)::int as payers, coalesce(sum(owed), 0)::text as owed, coalesce(sum(paid), 0)::text as paid,
             coalesce(sum(owed - paid), 0)::text as balance, count(*) filter (where ova > 0)::int as late, coalesce(sum(ova), 0)::text as "lateSum",
             (select count(*)::int from soon) as soon, (select coalesce(sum(amt), 0)::text from soon) as "soonSum", (select min(nx)::text from soon) as "soonOn"
      from fam`;
    return r;
  }
  const [r] = await sql<Summary[]>`
    with ${yearAcc(plan, cut.service)},
    soon as (select * from acc where overdue = 0 and next_amt > 0 and next_on <= ${today()} + ${plan.soon}::int)
    select count(*)::int as families, count(*) filter (where paid > 0)::int as payers,
           coalesce(sum(owed), 0)::text as owed, coalesce(sum(paid), 0)::text as paid, coalesce(sum(balance), 0)::text as balance,
           count(*) filter (where overdue > 0)::int as late, coalesce(sum(overdue), 0)::text as "lateSum",
           (select count(*)::int from soon) as soon, (select coalesce(sum(next_amt), 0)::text from soon) as "soonSum", (select min(next_on)::text from soon) as "soonOn"
    from acc`;
  return r;
}

/** Every family with a charge in the plan: the account, the children's first names, and when it is overdue or next due. Overdue first, then the largest balance. */
export async function feeLines(plan: Year, q: string, actor: string, cut: Cut = {}): Promise<FeeLine[]> {
  const want = q.trim();
  const on = cutOn(cut);
  return sql<FeeLine[]>`
    with found as (select c from pii.find_children(${school()}, ${want}, ${actor}) c),
    first_parent as (
      select distinct on (p.family_id) p.family_id, pp.first_name, pp.last_name
      from parent p join pii.parent pp on pp.parent_id = p.id
      where p.tenant_id = ${school()}
      order by p.family_id, p.created_at, p.id
    ), ${yearAcc(plan, cut.service)}${on ? sql`, ${kids(plan, cut)}` : sql``}, shown as (
      select a.family_id from acc a
      where (${on ? sql`a.family_id in (select family_id from sel)` : sql`true`}) and (${want} = ''
          or exists (select 1 from parent p join pii.parent pp on pp.parent_id = p.id
                     where p.family_id = a.family_id and strpos(lower(pp.first_name || ' ' || pp.last_name), lower(${want})) > 0)
          or exists (select 1 from family_child fc where fc.family_id = a.family_id and fc.child_id in (select c from found)))
    ), rows as (
      select a.family_id, a.owed, a.paid, a.balance, a.overdue, a.due_so_far, a.since, a.next_on, a.next_amt
      from acc a join shown on shown.family_id = a.family_id
    )
    select r.family_id::text as id, exists (select 1 from fee_check k where k.family_id = r.family_id and k.settled_at is null) as held, fp.first_name as first, pii.family_name(r.family_id) as last,
           coalesce((select jsonb_agg(jsonb_build_object('id', fc.child_id, 'name', n.first_name, 'code', yp.grade_code, 'grade', g.name) order by n.first_name)
                     from family_child fc cross join lateral pii.read_child(fc.child_id, ${actor}) n
                     left join academic_year y on y.tenant_id = fc.tenant_id and y.label = ${plan.label}
                     left join year_programme yp on yp.child_id = fc.child_id and yp.academic_year_id = y.id
                     left join grade g on g.tenant_id = yp.tenant_id and g.code = yp.grade_code
                     where fc.family_id = r.family_id), '[]') as kids,
           case when r.overdue > 0 then 'overdue'
                when r.next_amt > 0 and r.next_on <= ${today()} + ${plan.soon}::int then 'soon'
                when r.balance <= 0 then 'full' else 'ok' end as status,
           (r.next_on - ${today()})::int as days,
           (select min(c.label) from fee_charge c where c.family_id = r.family_id and c.plan_id = ${plan.id} and c.due_on = r.next_on and c.kind = 'instalment') as "nextLabel",
           r.owed::text, r.paid::text, r.balance::text, r.overdue::text, r.due_so_far::text as "dueSoFar", r.since::text,
           r.next_on::text as "nextOn", r.next_amt::text as "nextAmt",
           rc.receipt_no as receipt, coalesce(rc.n, 0)::int as receipts,
           (select jsonb_build_object('id', p.id, 'first', pp.first_name) from parent p join pii.parent pp on pp.parent_id = p.id
             where p.family_id = r.family_id and regexp_replace(coalesce(pp.phone, ''), '[[:space:]+-]', '', 'g') ~ '^(91)?[0-9]{10}$'
             order by (p.relation = 'Mother') desc, p.created_at, p.id limit 1) as "waTo",
           exists (select 1 from parent p join pii.parent pp on pp.parent_id = p.id
                    where p.family_id = r.family_id and nullif(btrim(pp.email), '') is not null) as emailable,
           (select nullif(concat_ws(' · ', case when bool_or(s.channel = 'whatsapp') then 'WhatsApp opened' end,
                   case when bool_or(s.channel = 'email' and s.state = 'sent') then 'emailed'
                        when bool_or(s.channel = 'email' and s.state = 'queued') then 'email waiting' end), '')
              from fee_receipt_send s where s.payment_id = rc.payment_id) as "receiptSent",
           coalesce(od.years, '[]') as "otherDue", coalesce(pt.parts, '[]') as parts
    from rows r left join first_parent fp on fp.family_id = r.family_id
    left join lateral (
      select x.receipt_no, x.payment_id, count(*) over () as n from fee_receipt x
      where x.family_id = r.family_id and x.tenant_id = ${school()} and x.status <> 'cancelled'
      -- the newest receipt for the year on screen first (Nimish 21 Dec: a 2026-27 transport receipt hid the 2027-28 joining one)
      order by coalesce(x.receipt_applied @> jsonb_build_array(jsonb_build_object('year', ${plan.label}::text)), false) desc,
               x.paid_on desc, x.issued_at desc, x.receipt_no desc limit 1
    ) rc on true
    left join (
      select o.family_id, jsonb_agg(jsonb_build_object('year', o.year_label, 'amount', o.rest, 'since', o.since) order by o.year_label) as years
      from (
        select s.family_id, fp.year_label, sum(s.amount - s.paid) as rest, min(s.due_on) as since
        from ${STEPS(cut.service)} s join fee_plan fp on fp.id = s.plan_id
        where s.tenant_id = ${school()} and s.plan_id <> ${plan.id} and s.due_on <= ${today()} and s.amount > s.paid group by s.family_id, fp.year_label
      ) o group by o.family_id
    ) od on od.family_id = r.family_id
    ${cut.service ? sql`cross join (select '[]'::jsonb as parts) pt` : sql`left join (
      select o.family_id, jsonb_agg(jsonb_build_object('service', o.service, 'balance', o.balance, 'overdue', o.overdue) order by array_position(${[...FEE_SERVICES]}::text[], o.service)) as parts
      from (
        select s.family_id, s.service, sum(s.amount - s.paid) as balance, coalesce(sum(greatest(0, s.amount - s.paid)) filter (where s.due_on <= ${today()}), 0) as overdue
        from fee_service_step s where s.tenant_id = ${school()} and s.plan_id = ${plan.id} group by s.family_id, s.service having sum(s.amount) <> 0 or sum(s.paid) <> 0
      ) o group by o.family_id having count(*) > 1
    ) pt on pt.family_id = r.family_id`}
    order by case when r.overdue > 0 then 0 when r.next_amt > 0 and r.next_on <= ${today()} + ${plan.soon}::int then 1 when r.balance > 0 then 2 else 3 end,
             r.overdue desc, r.balance desc, lower(fp.last_name) nulls last, r.family_id`;
}

/** How many families the year charges for each service, those it charges at all (ADR 0296). */
export async function serviceCounts(plan: Year): Promise<{ service: FeeService; families: number }[]> {
  return sql<{ service: FeeService; families: number }[]>`
    select s.service, count(distinct s.family_id)::int as families from fee_service_step s
    where s.tenant_id = ${school()} and s.plan_id = ${plan.id} and (s.amount <> 0 or s.paid <> 0) group by s.service order by array_position(${[...FEE_SERVICES]}::text[], s.service)`;
}

/** Every family with a charge, for the form's list, named by its first parent as on Families. */
export async function feeFamilies(plan: Year): Promise<Option[]> {
  return sql<Option[]>`
    select a.family_id::text as id, coalesce(nullif(btrim(fp.first_name || ' ' || fp.last_name), ''), 'Family') as name
    from fee_account a
    left join lateral (
      select pp.first_name, pp.last_name from parent p join pii.parent pp on pp.parent_id = p.id
      where p.family_id = a.family_id order by p.created_at, p.id limit 1
    ) fp on true
    where a.tenant_id = ${school()} and exists (select 1 from fee_charge c where c.family_id = a.family_id and c.plan_id = ${plan.id})
    order by lower(fp.last_name) nulls last, lower(fp.first_name) nulls last, a.family_id`;
}

export const todayText = async (): Promise<string> => (await sql<{ d: string }[]>`select ${today()}::text as d`)[0].d;

/** A payment just recorded, for the notice: its amount, the family's last name and the family's balance now, every year. */
export async function recorded(id: string): Promise<Recorded | null> {
  const [r] = await sql<(Omit<Recorded, "send" | "twin"> & { twinLast: string | null; twinAmount: number | null; twinOn: string | null })[]>`
    select fee_transfer_amount(p.id)::text as amount,
           (select coalesce(jsonb_agg(jsonb_build_object('no', w.receipt_no, 'amount', w.amount, 'covers', w.covers) order by w.receipt_seq), '[]')
              from fee_payment w where (w.id = p.id or w.part_of = p.id) and w.receipt_no is not null) as receipts, p.paid_on::text as "paidOn", p.family_id::text as family,
           coalesce((select a.balance from fee_account a where a.family_id = p.family_id and a.tenant_id = p.tenant_id), 0)::text as balance,
           pii.family_name(p.family_id) as last,
           t.last as "twinLast", t.amount as "twinAmount", t.on as "twinOn"
    from fee_payment p
    ${twinJoin()}
    where p.id = ${id} and p.tenant_id = ${school()}`;
  if (!r) return null;
  const { twinLast, twinAmount, twinOn, ...rest } = r;
  return { ...rest, twin: twinOf({ twinLast, twinAmount, twinOn }), send: await sendTo(r.family) };
}

export type FamilyPayment = {
  id: string; paidOn: string; route: string; reference: string | null; bank: string | null; forYear: string | null; amount: number; receipt: string | null; reversed: boolean;
  /** what it is for, and the transfer it came in (see `Pay`, [family]/data.ts) */
  services: string[]; whole: number; part: boolean; receipts: string | null;
};

/** One family's payments, newest first, for its own page: a payment put right (reversed) stays in the list and has no receipt to send. */
export async function familyPayments(family: string): Promise<FamilyPayment[]> {
  const rows = await sql<FamilyPayment[]>`
    select p.id::text, p.paid_on::text as "paidOn", p.route, p.reference, p.bank, p.amount::float8 as amount,
           ${payFor()}, (p.reverses is not null or r.id is not null) as reversed
    from fee_payment p left join fee_payment r on r.reverses = p.id left join fee_plan y on y.id = p.plan_id
    where p.family_id = ${family} and p.tenant_id = ${school()}
    order by p.paid_on desc, p.created_at desc, p.receipt_seq, p.id`;
  return rows.map((p) => (p.reversed ? { ...p, receipt: null } : p));
}

/** The setup card's line: families with a charge in the newest plan, and how many are overdue. */
export async function feeCounts(): Promise<{ families: number; overdue: number } | null> {
  const plan = await newestPlan();
  if (!plan) return null;
  const [r] = await sql<{ families: number; overdue: number }[]>`
    with ${yearAcc(plan)}
    select count(*)::int as families, count(*) filter (where overdue > 0)::int as overdue from acc`;
  return r;
}

/** Families with an open check, oldest raised first, named by the first parent as on Families. */
export async function needCheck(): Promise<Option[]> {
  return sql<Option[]>`
    select k.family_id::text as id, coalesce(nullif(btrim(fp.first_name || ' ' || fp.last_name), ''), 'Family') as name
    from (select family_id, min(raised_at) as at from fee_check where tenant_id = ${school()} and settled_at is null group by family_id) k
    left join lateral (
      select pp.first_name, pp.last_name from parent p join pii.parent pp on pp.parent_id = p.id
      where p.family_id = k.family_id order by p.created_at, p.id limit 1
    ) fp on true
    order by k.at, k.family_id`;
}

export type Reminder = { state: "due" | "held" | "nothing due" | "no phone"; due: string; pay_links: boolean; reminders: { parent_first_name: string; wa_link: string }[] };

/** The engine's WhatsApp reminder for one family: what is due now and a link per parent (with `link`, that parent's message carries a pay link, ADR 0227: only the office's click asks for one). An engine that does not answer is its sentence. */
export async function reminder(family: string, actor: string, link?: { pay_link_for: number; site?: string }): Promise<Reminder | { down: string }> {
  try {
    const res = await engineSend("/fees/reminder", { actor, family_id: family, ...link });
    return res.ok ? ((await res.json()) as Reminder) : { down: "The reminder could not be made." };
  } catch (e) {
    if (e instanceof EngineDown) return { down: e.message };
    throw e;
  }
}

/** Where a parent's WhatsApp button goes: the office's click (which makes that parent's pay link and then opens the chat) while the school's pay-link switch is on, else the chat itself. */
export const waHref = (family: string, i: number, got: Reminder | { down: string }, wa_link: string) => ("pay_links" in got && got.pay_links ? `/fees/${family}/whatsapp?parent=${i}` : wa_link);
