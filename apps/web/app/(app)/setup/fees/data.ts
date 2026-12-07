import { sql } from "@/lib/db";
import { school, today } from "@/lib/queries-coordinator";

// Fee desk (School-OS F2, ADR 0144). Owed, paid and balance come from the view `fee_account` (charges minus payments, nothing else); the
// dates come from the charges. A child's name is read only through `pii.read_child`, a parent's is `pii.parent`.

export type Year = { id: string; label: string };
export type FeeLine = {
  id: string; first: string | null; last: string | null; kids: string[];
  owed: string; paid: string; balance: string;
  overdue: string; since: string | null; nextOn: string | null; nextAmt: string | null;
};
export type Yardsticks = { nextName: string | null; nextOn: string | null };
export type Summary = { families: number; owed: string; paid: string; balance: string; late: number; lateSum: string; worstLast: string | null; worstAmt: string | null };
export type Option = { id: string; name: string };
export type Recorded = { amount: string; last: string | null; balance: string };

/** The school's newest fee plan by its start. */
export async function newestPlan(): Promise<Year | null> {
  const [r] = await sql<Year[]>`select id::text, year_label as label from fee_plan where tenant_id = ${school()} order by starts_on desc limit 1`;
  return r ?? null;
}

/** The plan's totals, who is overdue and the most overdue family. Reads no child's name; only that one family's last name, from its first parent as on Families. */
export async function feeSummary(plan: string): Promise<Summary> {
  const [r] = await sql<Summary[]>`
    with steps as (
      select c.family_id, c.due_on, sum(sum(c.amount)) over (partition by c.family_id order by c.due_on) as cum
      from fee_charge c where c.tenant_id = ${school()} and c.plan_id = ${plan} group by c.family_id, c.due_on
    ), due as (
      select c.family_id, c.due_on, sum(sum(c.amount)) over (partition by c.family_id order by c.due_on) as cum
      from fee_charge c where c.tenant_id = ${school()} group by c.family_id, c.due_on
    ), acc as (
      select a.family_id, a.owed, a.paid, a.balance,
             greatest(0, coalesce((select max(s.cum) from due s where s.family_id = a.family_id and s.due_on <= ${today()}), 0) - a.paid) as overdue
      from fee_account a where a.tenant_id = ${school()} and exists (select 1 from steps s where s.family_id = a.family_id)
    ), worst as (select family_id, overdue from acc where overdue > 0 order by overdue desc, balance desc, family_id limit 1)
    select count(*)::int as families, coalesce(sum(owed), 0)::text as owed, coalesce(sum(paid), 0)::text as paid, coalesce(sum(balance), 0)::text as balance,
           count(*) filter (where overdue > 0)::int as late, coalesce(sum(overdue), 0)::text as "lateSum",
           (select pp.last_name from worst w join parent p on p.family_id = w.family_id join pii.parent pp on pp.parent_id = p.id order by p.created_at, p.id limit 1) as "worstLast",
           (select overdue::text from worst) as "worstAmt"
    from acc`;
  return r;
}

/** Every family with a charge in the plan: the account, the children's first names, and when it is overdue or next due. Overdue first, then the largest balance. */
export async function feeLines(plan: string, q: string, actor: string): Promise<FeeLine[]> {
  const want = q.trim();
  return sql<FeeLine[]>`
    with found as (select c from pii.find_children(${school()}, ${want}, ${actor}) c),
    first_parent as (
      select distinct on (p.family_id) p.family_id, pp.first_name, pp.last_name
      from parent p join pii.parent pp on pp.parent_id = p.id
      where p.tenant_id = ${school()}
      order by p.family_id, p.created_at, p.id
    ), steps as (
      select c.family_id, c.due_on, sum(c.amount) as amt, sum(sum(c.amount)) over (partition by c.family_id order by c.due_on) as cum
      from fee_charge c where c.tenant_id = ${school()} and c.plan_id = ${plan} group by c.family_id, c.due_on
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
             nx.due_on as next_on, least(nx.cum - a.paid, nx.amt) as next_amt
      from fee_account a join shown on shown.family_id = a.family_id
      left join lateral (
        select s.due_on, s.cum, s.amt from steps s where s.family_id = a.family_id and s.due_on > ${today()} and s.cum > a.paid order by s.due_on limit 1
      ) nx on true
    )
    select r.family_id::text as id, fp.first_name as first, fp.last_name as last,
           coalesce((select array_agg(n.first_name order by n.first_name) from family_child fc cross join lateral pii.read_child(fc.child_id, ${actor}) n
                     where fc.family_id = r.family_id), '{}') as kids,
           r.owed::text, r.paid::text, r.balance::text, r.overdue::text, r.since::text,
           r.next_on::text as "nextOn", r.next_amt::text as "nextAmt"
    from rows r left join first_parent fp on fp.family_id = r.family_id
    order by r.overdue desc, r.balance desc, lower(fp.last_name) nulls last, r.family_id`;
}

/** Every family with a charge, for the form's list, named by its first parent as on Families. */
export async function feeFamilies(plan: string): Promise<Option[]> {
  return sql<Option[]>`
    select a.family_id::text as id, coalesce(nullif(btrim(fp.first_name || ' ' || fp.last_name), ''), 'Family') as name
    from fee_account a
    left join lateral (
      select pp.first_name, pp.last_name from parent p join pii.parent pp on pp.parent_id = p.id
      where p.family_id = a.family_id order by p.created_at, p.id limit 1
    ) fp on true
    where a.tenant_id = ${school()} and exists (select 1 from fee_charge c where c.family_id = a.family_id and c.plan_id = ${plan})
    order by lower(fp.last_name) nulls last, lower(fp.first_name) nulls last, a.family_id`;
}

/** The next instalment of the plan that has not come due (one due today is already overdue). */
export async function nextInstalment(plan: string): Promise<Yardsticks> {
  const [r] = await sql<Yardsticks[]>`
    select name as "nextName", due_on::text as "nextOn" from fee_instalment
    where tenant_id = ${school()} and plan_id = ${plan} and due_on > ${today()} order by due_on limit 1`;
  return r ?? { nextName: null, nextOn: null };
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
