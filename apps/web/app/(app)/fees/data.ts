import { sql } from "@/lib/db";
import { EngineDown, engineSend } from "@/lib/engine";
import { school, today } from "@/lib/queries-coordinator";

// Fee desk (School-OS F2, ADR 0144). Owed, paid and balance come from the view `fee_account` (charges minus payments, nothing else); the
// dates come from the charges. A child's name is read only through `pii.read_child`, a parent's is `pii.parent`.

export type Year = { id: string; label: string; soon: number };
export type Status = "overdue" | "soon" | "ok" | "full";
export type Kid = { id: string; name: string; code: string | null; grade: string | null };
export type FeeLine = {
  id: string; held: boolean; first: string | null; last: string | null; kids: Kid[]; status: Status; days: number | null; nextLabel: string | null;
  owed: string; paid: string; balance: string;
  overdue: string; since: string | null; nextOn: string | null; nextAmt: string | null;
};
export type Summary = { families: number; payers: number; owed: string; paid: string; balance: string; late: number; lateSum: string; soon: number; soonSum: string; soonOn: string | null };
export type Option = { id: string; name: string };
export type Recorded = { amount: string; last: string | null; balance: string };

/** The school's fee plan for the year asked for, else the one whose period holds today, else its newest by start. */
export async function newestPlan(year?: string): Promise<Year | null> {
  const [r] = await sql<Year[]>`
    select id::text, year_label as label, due_soon_days as soon from fee_plan where tenant_id = ${school()}
    order by (year_label = ${year ?? ""}) desc, (${today()} between starts_on and ends_on) desc, starts_on desc limit 1`;
  return r ?? null;
}

/** The labels of the school's fee plans, newest first. */
export async function planYears(): Promise<string[]> {
  return (await sql<{ y: string }[]>`select year_label as y from fee_plan where tenant_id = ${school()} order by starts_on desc`).map((r) => r.y);
}

/** Money for this section (DESIGN.md rule 7): whole rupees with Indian grouping and no paise, paise only when the amount is not whole. */
export const rs = (amount: string | number): string => {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "₹0";
  const whole = Math.round(n * 100) % 100 === 0;
  return `${n < 0 ? "−" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
};

/** An ISO date as DD-Mon-YYYY. */
export const dmy = (iso: string): string => {
  const [y, m, d] = iso.split("-");
  return `${d}-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]}-${y}`;
};

/** The plan's totals, who is overdue and who is due within the plan's `due_soon_days`. Reads no name.
 * Next due is on the overdue basis: this plan's dates (`steps`), but what every plan has charged by that date (`due`) less every payment. */
export async function feeSummary(plan: Year): Promise<Summary> {
  const [r] = await sql<Summary[]>`
    with steps as (
      select c.family_id, c.due_on, sum(c.amount) as amt
      from fee_charge c where c.tenant_id = ${school()} and c.plan_id = ${plan.id} group by c.family_id, c.due_on
    ), due as (
      select c.family_id, c.due_on, sum(sum(c.amount)) over (partition by c.family_id order by c.due_on) as cum
      from fee_charge c where c.tenant_id = ${school()} group by c.family_id, c.due_on
    ), acc as (
      select a.family_id, a.owed, a.paid, a.balance, nx.due_on as next_on, greatest(0, least(nx.cum - a.paid, nx.amt)) as next_amt,
             greatest(0, coalesce((select max(s.cum) from due s where s.family_id = a.family_id and s.due_on <= ${today()}), 0) - a.paid) as overdue
      from fee_account a
      left join lateral (
        select s.due_on, d.cum, s.amt from steps s join due d on d.family_id = s.family_id and d.due_on = s.due_on
        where s.family_id = a.family_id and s.due_on > ${today()} and d.cum > a.paid order by s.due_on limit 1
      ) nx on true
      where a.tenant_id = ${school()} and exists (select 1 from steps s where s.family_id = a.family_id)
    ), soon as (select * from acc where overdue = 0 and next_amt > 0 and next_on <= ${today()} + ${plan.soon}::int)
    select count(*)::int as families, count(*) filter (where paid > 0)::int as payers,
           coalesce(sum(owed), 0)::text as owed, coalesce(sum(paid), 0)::text as paid, coalesce(sum(balance), 0)::text as balance,
           count(*) filter (where overdue > 0)::int as late, coalesce(sum(overdue), 0)::text as "lateSum",
           (select count(*)::int from soon) as soon, (select coalesce(sum(next_amt), 0)::text from soon) as "soonSum", (select min(next_on)::text from soon) as "soonOn"
    from acc`;
  return r;
}

/** Every family with a charge in the plan: the account, the children's first names, and when it is overdue or next due. Overdue first, then the largest balance. */
export async function feeLines(plan: Year, q: string, actor: string): Promise<FeeLine[]> {
  const want = q.trim();
  return sql<FeeLine[]>`
    with found as (select c from pii.find_children(${school()}, ${want}, ${actor}) c),
    first_parent as (
      select distinct on (p.family_id) p.family_id, pp.first_name, pp.last_name
      from parent p join pii.parent pp on pp.parent_id = p.id
      where p.tenant_id = ${school()}
      order by p.family_id, p.created_at, p.id
    ), steps as (
      select c.family_id, c.due_on, sum(c.amount) as amt
      from fee_charge c where c.tenant_id = ${school()} and c.plan_id = ${plan.id} group by c.family_id, c.due_on
    ), due as (
      select c.family_id, c.due_on, sum(sum(c.amount)) over (partition by c.family_id order by c.due_on) as cum
      from fee_charge c where c.tenant_id = ${school()} group by c.family_id, c.due_on
    ), shown as (
      select a.family_id from fee_account a
      where a.tenant_id = ${school()} and exists (select 1 from steps s where s.family_id = a.family_id)
        and (${want} = ''
          or exists (select 1 from parent p join pii.parent pp on pp.parent_id = p.id
                     where p.family_id = a.family_id and strpos(lower(pp.first_name || ' ' || pp.last_name), lower(${want})) > 0)
          or exists (select 1 from family_child fc where fc.family_id = a.family_id and fc.child_id in (select c from found)))
    ), rows as (
      select a.family_id, a.owed, a.paid, a.balance,
             greatest(0, coalesce((select max(s.cum) from due s where s.family_id = a.family_id and s.due_on <= ${today()}), 0) - a.paid) as overdue,
             (select min(s.due_on) from due s where s.family_id = a.family_id and s.due_on <= ${today()} and s.cum > a.paid) as since,
             nx.due_on as next_on, greatest(0, least(nx.cum - a.paid, nx.amt)) as next_amt
      from fee_account a join shown on shown.family_id = a.family_id
      left join lateral (
        select s.due_on, d.cum, s.amt from steps s join due d on d.family_id = s.family_id and d.due_on = s.due_on
        where s.family_id = a.family_id and s.due_on > ${today()} and d.cum > a.paid order by s.due_on limit 1
      ) nx on true
    )
    select r.family_id::text as id, exists (select 1 from fee_check k where k.family_id = r.family_id and k.settled_at is null) as held, fp.first_name as first, fp.last_name as last,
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
           r.owed::text, r.paid::text, r.balance::text, r.overdue::text, r.since::text,
           r.next_on::text as "nextOn", r.next_amt::text as "nextAmt"
    from rows r left join first_parent fp on fp.family_id = r.family_id
    order by case when r.overdue > 0 then 0 when r.next_amt > 0 and r.next_on <= ${today()} + ${plan.soon}::int then 1 when r.balance > 0 then 2 else 3 end,
             r.overdue desc, r.balance desc, lower(fp.last_name) nulls last, r.family_id`;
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

/** A payment just recorded, for the notice: its amount, the family's last name and the balance now. */
export async function recorded(id: string): Promise<Recorded | null> {
  const [r] = await sql<Recorded[]>`
    select p.amount::text as amount, a.balance::text as balance,
           (select pp.last_name from parent pa join pii.parent pp on pp.parent_id = pa.id where pa.family_id = p.family_id order by pa.created_at, pa.id limit 1) as last
    from fee_payment p join fee_account a on a.family_id = p.family_id
    where p.id = ${id} and p.tenant_id = ${school()}`;
  return r ?? null;
}

/** The setup card's line: families with a charge in the newest plan, and how many are overdue. */
export async function feeCounts(): Promise<{ families: number; overdue: number } | null> {
  const plan = await newestPlan();
  if (!plan) return null;
  const [r] = await sql<{ families: number; overdue: number }[]>`
    with steps as (
      select c.family_id, c.due_on, sum(sum(c.amount)) over (partition by c.family_id order by c.due_on) as cum
      from fee_charge c where c.tenant_id = ${school()} and c.plan_id = ${plan.id} group by c.family_id, c.due_on
    ), due as (
      select c.family_id, c.due_on, sum(sum(c.amount)) over (partition by c.family_id order by c.due_on) as cum
      from fee_charge c where c.tenant_id = ${school()} group by c.family_id, c.due_on
    )
    select (select count(distinct family_id)::int from steps) as families,
           (select count(*)::int from fee_account a where a.tenant_id = ${school()} and exists (select 1 from steps s where s.family_id = a.family_id)
              and coalesce((select max(s.cum) from due s where s.family_id = a.family_id and s.due_on <= ${today()}), 0) > a.paid) as overdue`;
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

export type Reminder = { state: "due" | "held" | "nothing due" | "no phone"; due: string; reminders: { parent_first_name: string; wa_link: string }[] };

/** The engine's WhatsApp reminder for one family: what is due now and a link per parent. An engine that does not answer is its sentence. */
export async function reminder(family: string, actor: string): Promise<Reminder | { down: string }> {
  try {
    const res = await engineSend("/fees/reminder", { actor, family_id: family });
    return res.ok ? ((await res.json()) as Reminder) : { down: "The reminder could not be made." };
  } catch (e) {
    if (e instanceof EngineDown) return { down: e.message };
    throw e;
  }
}
