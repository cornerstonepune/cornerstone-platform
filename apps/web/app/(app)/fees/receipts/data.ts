import type { Receipt } from "@/components/receipt";
import { sql } from "@/lib/db";
import { rupees } from "@/lib/money-format";
import { school, today } from "@/lib/queries-coordinator";
import { dateWords } from "@/lib/week";

// The office's receipts (SO-receipt, ADR 0165). Every figure and word is read from the view `fee_receipt`, which the database
// wrote when the payment was recorded; nothing is worked out here and nothing is written. Names: parents from `pii.parent`,
// a child's first name only through `pii.read_child` (it logs who asked).
export const PER_PAGE = 20;
export type Row = { no: string; paidOn: string; family: string; amount: number; route: string; bank: string | null; status: string; familyId: string };

// the first parent's last name (a family with none on file shows "—")
const lastName = (family: unknown) => sql`(select nullif(pp.last_name, '') from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = ${family as string} order by p.created_at, p.id limit 1)`;

/** Whether the `fees.receipts` setting exists (receipts are switched on). */
export async function receiptsOn(): Promise<boolean> {
  const [r] = await sql<{ on: boolean }[]>`select exists (select 1 from config where tenant_id = ${school()} and key = 'fees.receipts') as on`;
  return Boolean(r?.on);
}

/** This financial year's receipts still standing: what is received (issued only) and what sits in cheques not yet cleared. */
export async function yearTotals(): Promise<{ n: number; sum: number; waitingSum: number }> {
  const [r] = await sql<{ n: number; sum: number; waitingSum: number }[]>`
    select count(*)::int as n, coalesce(sum(amount) filter (where status = 'issued'), 0)::float8 as sum,
           coalesce(sum(amount) filter (where status = 'cheque_waiting'), 0)::float8 as "waitingSum" from fee_receipt
    where tenant_id = ${school()} and status <> 'cancelled'
      and receipt_fy = (select to_char(y % 100, 'FM00') || '-' || to_char((y + 1) % 100, 'FM00')
                        from (select extract(year from ${today()})::int - case when extract(month from ${today()}) < 4 then 1 else 0 end as y) s)`;
  return { n: r?.n ?? 0, sum: r?.sum ?? 0, waitingSum: r?.waitingSum ?? 0 };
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
export async function list(q: string, page: number): Promise<{ rows: Row[]; of: number }> {
  const match = q
    ? sql`and (strpos(lower(r.receipt_no), lower(${q})) > 0 or exists (
        select 1 from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = r.family_id and strpos(lower(pp.last_name), lower(${q})) > 0))`
    : sql``;
  const [{ of }] = await sql<{ of: number }[]>`select count(*)::int as of from fee_receipt r where r.tenant_id = ${school()} ${match}`;
  const rows = await sql<Row[]>`
    select r.receipt_no as no, r.paid_on::text as "paidOn", coalesce(${lastName(sql`r.family_id`)}, '') as family, r.amount::float8 as amount, r.route, r.bank, r.status, r.family_id::text as "familyId"
    from fee_receipt r where r.tenant_id = ${school()} ${match}
    order by r.issued_at desc, r.receipt_seq desc limit ${PER_PAGE} offset ${(page - 1) * PER_PAGE}`;
  return { rows, of };
}

/** A real Indian mobile as `91` + 10 digits (10 digits, or 12 starting 91; spaces, + and - ignored), else null. */
export function mobile(phone: string | null): string | null {
  const d = (phone ?? "").replace(/[\s+-]/g, "");
  return /^\d{10}$/.test(d) ? `91${d}` : /^91\d{10}$/.test(d) ? d : null;
}

/** The office's WhatsApp link: the words are filled in, the site sends nothing. Only for a phone `mobile` accepts. */
export function whatsapp(phone: string, first: string, no: string, amount: number, paidOn: string, school: string): string {
  const to = mobile(phone) as string;
  const text = `Dear ${first}, thank you. Receipt ${no} for ${rupees(amount)} received on ${dateWords(paidOn)}. ${school}`;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

/** Who a family's receipt can be sent to (parents with a real mobile, first name and phone) and the school's name for the words. */
export async function sendTo(family: string): Promise<{ parents: { first: string; phone: string }[]; school: string }> {
  const rows = await sql<{ first: string; phone: string | null }[]>`
    select pp.first_name as first, pp.phone from parent p join pii.parent pp on pp.parent_id = p.id
    where p.family_id = ${family} order by (p.relation = 'Mother') desc, p.created_at, p.id`;
  const [t] = await sql<{ name: string }[]>`select name from tenant where id = ${school()}`;
  return { parents: rows.filter((r) => mobile(r.phone)).map((r) => ({ first: r.first, phone: r.phone as string })), school: t?.name ?? "" };
}

/** One receipt by its number, with who it is from; null when there is none. */
export async function one(no: string, actor: string): Promise<(Receipt & { phone: string | null; first: string; link: { family: string; kids: string[] } }) | null> {
  const [r] = await sql<(Omit<Receipt, "from" | "kids" | "school"> & { family: string })[]>`
    select r.receipt_no as no, r.paid_on::text as "paidOn", r.amount::float8 as amount, r.receipt_words as words, r.route, r.reference, r.bank,
           r.receipt_applied as applied, r.receipt_balance_after::float8 as "balanceAfter", r.status, r.cancelled_why as "why", r.cancelled_on::text as "on", r.family_id::text as family
    from fee_receipt r where r.tenant_id = ${school()} and r.receipt_no = ${no}`;
  if (!r) return null;
  const parents = await sql<{ first: string; last: string; phone: string | null }[]>`
    select pp.first_name as first, pp.last_name as last, pp.phone from parent p join pii.parent pp on pp.parent_id = p.id
    where p.family_id = ${r.family} order by (p.relation = 'Mother') desc, p.created_at, p.id`;
  const kids = await sql<{ first: string; id: string }[]>`
    select n.first_name as first, fc.child_id::text as id from family_child fc cross join lateral pii.read_child(fc.child_id, ${actor}) n
    where fc.family_id = ${r.family} order by n.first_name`;
  const who = parents.find((p) => mobile(p.phone)) ?? null;
  const [t] = await sql<{ name: string }[]>`select name from tenant where id = ${school()}`;
  const rest: Omit<typeof r, "family"> = { ...r };
  delete (rest as { family?: string }).family;
  return { ...rest, school: t?.name ?? "", from: parents.map((p) => `${p.first} ${p.last}`), kids: kids.map((k) => k.first), link: { family: r.family, kids: kids.map((k) => k.id) }, phone: who?.phone ?? null, first: (who ?? parents[0])?.first ?? "" };
}
