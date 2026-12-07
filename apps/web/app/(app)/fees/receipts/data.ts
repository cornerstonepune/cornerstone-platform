import type { Receipt } from "@/components/receipt";
import { sql } from "@/lib/db";
import { school, today } from "@/lib/queries-coordinator";

// The office's receipts (SO-receipt, ADR 0165). Every figure and word is read from the view `fee_receipt`, which the database
// wrote when the payment was recorded; nothing is worked out here and nothing is written. Names: parents from `pii.parent`,
// a child's first name only through `pii.read_child` (it logs who asked).
export const PER_PAGE = 20;
export type Row = { no: string; paidOn: string; family: string; amount: number; route: string; bank: string | null; status: string; familyId: string };

// the first parent's last name (a family with none on file falls back to a child's, read through `pii.read_child`, below)
const lastName = (family: unknown) => sql`(select nullif(pp.last_name, '') from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = ${family as string} order by p.created_at, p.id limit 1)`;

/** Whether the `fees.receipts` setting exists (receipts are switched on). */
export async function receiptsOn(): Promise<boolean> {
  const [r] = await sql<{ on: boolean }[]>`select exists (select 1 from config where tenant_id = ${school()} and key = 'fees.receipts') as on`;
  return Boolean(r?.on);
}

/** This financial year's receipts still standing, and what they received. */
export async function yearTotals(): Promise<{ n: number; sum: number }> {
  const [r] = await sql<{ n: number; sum: number }[]>`
    select count(*)::int as n, coalesce(sum(amount), 0)::float8 as sum from fee_receipt
    where tenant_id = ${school()} and status <> 'cancelled'
      and receipt_fy = (select to_char(y % 100, 'FM00') || '-' || to_char((y + 1) % 100, 'FM00')
                        from (select extract(year from ${today()})::int - case when extract(month from ${today()}) < 4 then 1 else 0 end as y) s)`;
  return { n: r?.n ?? 0, sum: r?.sum ?? 0 };
}

/** This financial year's cancelled receipts and the cheques not yet cleared (the strip's other two figures). */
export async function yearOther(): Promise<{ cancelled: number; waiting: number }> {
  const [r] = await sql<{ cancelled: number; waiting: number }[]>`
    select count(*) filter (where status = 'cancelled')::int as cancelled, count(*) filter (where status = 'cheque_waiting')::int as waiting from fee_receipt
    where tenant_id = ${school()}
      and receipt_fy = (select to_char(y % 100, 'FM00') || '-' || to_char((y + 1) % 100, 'FM00')
                        from (select extract(year from ${today()})::int - case when extract(month from ${today()}) < 4 then 1 else 0 end as y) s)`;
  return { cancelled: r?.cancelled ?? 0, waiting: r?.waiting ?? 0 };
}

/** One page of the list, newest first; `q` matches a receipt number or a parent's last name. `of`: how many match. */
export async function list(q: string, page: number, actor: string): Promise<{ rows: Row[]; of: number }> {
  const match = q
    ? sql`and (strpos(lower(r.receipt_no), lower(${q})) > 0 or exists (
        select 1 from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = r.family_id and strpos(lower(pp.last_name), lower(${q})) > 0))`
    : sql``;
  const [{ of }] = await sql<{ of: number }[]>`select count(*)::int as of from fee_receipt r where r.tenant_id = ${school()} ${match}`;
  const rows = await sql<Row[]>`
    select r.receipt_no as no, r.paid_on::text as "paidOn", coalesce(${lastName(sql`r.family_id`)}, '') as family, r.amount::float8 as amount, r.route, r.bank, r.status, r.family_id::text as "familyId"
    from fee_receipt r where r.tenant_id = ${school()} ${match}
    order by r.issued_at desc, r.receipt_seq desc limit ${PER_PAGE} offset ${(page - 1) * PER_PAGE}`;
  for (const r of rows.filter((x) => !x.family)) {
    const [c] = await sql<{ last: string }[]>`
      select n.last_name as last from family_child fc cross join lateral pii.read_child(fc.child_id, ${actor}) n
      where fc.family_id = ${r.familyId} and n.last_name <> '' order by fc.child_id limit 1`;
    r.family = c?.last ?? "";
  }
  return { rows, of };
}

/** One receipt by its number, with who it is from; null when there is none. */
export async function one(no: string, actor: string): Promise<(Receipt & { phone: string | null; first: string }) | null> {
  const [r] = await sql<(Omit<Receipt, "from" | "kids" | "school"> & { family: string })[]>`
    select r.receipt_no as no, r.paid_on::text as "paidOn", r.amount::float8 as amount, r.receipt_words as words, r.route, r.reference, r.bank,
           r.receipt_applied as applied, r.receipt_balance_after::float8 as "balanceAfter", r.status, r.cancelled_why as "why", r.cancelled_on::text as "on", r.family_id::text as family
    from fee_receipt r where r.tenant_id = ${school()} and r.receipt_no = ${no}`;
  if (!r) return null;
  const parents = await sql<{ first: string; last: string; phone: string | null }[]>`
    select pp.first_name as first, pp.last_name as last, pp.phone from parent p join pii.parent pp on pp.parent_id = p.id
    where p.family_id = ${r.family} order by p.created_at, p.id`;
  const kids = await sql<{ first: string }[]>`
    select n.first_name as first from family_child fc cross join lateral pii.read_child(fc.child_id, ${actor}) n
    where fc.family_id = ${r.family} order by n.first_name`;
  const [t] = await sql<{ name: string }[]>`select name from tenant where id = ${school()}`;
  const rest: Omit<typeof r, "family"> = { ...r };
  delete (rest as { family?: string }).family;
  return { ...rest, school: t?.name ?? "", from: parents.map((p) => `${p.first} ${p.last}`), kids: kids.map((k) => k.first), phone: parents[0]?.phone ?? null, first: parents[0]?.first ?? "" };
}
