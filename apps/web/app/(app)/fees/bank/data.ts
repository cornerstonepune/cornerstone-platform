import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";

// Bank tally (School-OS F2, ADR 0144 item 8). Counts read no names; a family's last name is read through `pii.parent` only for the rows shown.
export type Proposed = { id: string; lineOn: string; amount: string; narration: string; payId: string; familyId: string; last: string | null; route: string; paidOn: string; reference: string | null };
/** `left`: what is still to find of the line, less than its amount when one of its payments was reversed. */
export type NoPayment = { id: string; lineOn: string; amount: string; left: string; narration: string };
export type NotInBank = { id: string; familyId: string; last: string | null; paidOn: string; route: string; reference: string | null; amount: string };
export type Matched = { id: string; lineId: string; lineOn: string; amount: string; whole: string; narration: string; familyId: string | null; last: string | null; by: string; aside: boolean; note: string | null };
export type Tally = { latest: string | null; lines: number; matched: number; aside: number; proposed: number; noPayment: number; transfers: number };

const LAST = () => sql`pii.family_name(f.id)`;

// One transfer for school fees and transport is two payments (ADR 0296): the bank's side of it is the first, with their sum.
// A line is "proposed" only while its payment still stands (the engine's _DEAD rule): not a reversal, not reversed, in no match.
const STANDS = () => sql`exists (select 1 from fee_payment sp where sp.id = l.proposed_payment_id and sp.reverses is null
  and not exists (select 1 from fee_payment r where r.reverses = sp.id) and not exists (select 1 from fee_bank_match sm where sm.payment_id = sp.id))`;
// A transfer the engine has proposed to an undecided line is not "not in the bank" (the engine's `unlisted`).
const UNPROPOSED = () => sql`not exists (select 1 from pii.fee_bank_line o where o.proposed_payment_id = p.id
  and not exists (select 1 from fee_bank_match m2 where m2.line_id = o.id))`;

// A match whose payment was reversed no longer counts (ADR 0312).
const COUNTS = (m: string) => sql`(${sql(m)}.payment_id is null or not exists (select 1 from fee_payment z where z.reverses = ${sql(m)}.payment_id))`;
const FOUND = () => sql`(select sum(fee_transfer_amount(c.payment_id)) from fee_bank_match c where c.line_id = l.id and c.payment_id is not null and ${COUNTS("c")})`;
// Waiting: neither set aside nor made up by standing payments.
const WAITS = () => sql`case when ${FOUND()} is null then not exists (select 1 from fee_bank_match m where m.line_id = l.id and m.payment_id is null) else ${FOUND()} <> l.amount end`;
// A line set aside and later found to be a fee is a fee (ADR 0312): the first word on it is kept, and shown nowhere.
const NOT_LATER = () => sql`(m.payment_id is not null or not exists (select 1 from fee_bank_match f where f.line_id = m.line_id and f.payment_id is not null and ${COUNTS("f")})) and ${COUNTS("m")}`;

export async function tally(): Promise<Tally> {
  const [r] = await sql<Tally[]>`
    select (select max(to_on)::text from fee_bank_statement where tenant_id = ${school()}) as latest,
           (select count(*)::int from pii.fee_bank_line where tenant_id = ${school()}) as lines,
           (select count(*)::int from pii.fee_bank_line l where l.tenant_id = ${school()} and ${FOUND()} = l.amount) as matched,
           (select count(*)::int from fee_bank_match m where m.tenant_id = ${school()} and m.payment_id is null and ${NOT_LATER()}) as aside,
           (select count(*)::int from pii.fee_bank_line l where l.tenant_id = ${school()} and ${STANDS()} and ${WAITS()}) as proposed,
           (select count(*)::int from pii.fee_bank_line l where l.tenant_id = ${school()} and not ${STANDS()} and ${WAITS()}) as "noPayment",
           (select count(*)::int from fee_payment p
             where p.tenant_id = ${school()} and p.reverses is null and p.part_of is null and p.route in ('transfer', 'cheque')
               and p.paid_on <= (select max(to_on) from fee_bank_statement where tenant_id = ${school()})
               and not exists (select 1 from fee_payment r where r.reverses = p.id)
               and not exists (select 1 from fee_bank_match m where m.payment_id = p.id)
               and ${UNPROPOSED()}) as transfers`;
  return r;
}

export async function proposed(): Promise<Proposed[]> {
  return sql<Proposed[]>`
    select l.id::text, l.line_on::text as "lineOn", l.amount::text, l.narration, p.id::text as "payId", f.id::text as "familyId", ${LAST()} as last, p.route, p.paid_on::text as "paidOn", p.reference
    from pii.fee_bank_line l join fee_payment p on p.id = l.proposed_payment_id join family f on f.id = p.family_id
    where l.tenant_id = ${school()} and ${STANDS()} and ${WAITS()}
    order by l.line_on, l.created_at, l.id`;
}

export async function noPayment(): Promise<NoPayment[]> {
  return sql<NoPayment[]>`
    select l.id::text, l.line_on::text as "lineOn", l.amount::text, (l.amount - coalesce(${FOUND()}, 0))::text as left, l.narration from pii.fee_bank_line l
    where l.tenant_id = ${school()} and not ${STANDS()} and ${WAITS()}
    order by l.line_on, l.created_at, l.id`;
}

export async function notInBank(): Promise<NotInBank[]> {
  return sql<NotInBank[]>`
    select p.id::text, f.id::text as "familyId", ${LAST()} as last, p.paid_on::text as "paidOn", p.route, p.reference, fee_transfer_amount(p.id)::text as amount
    from fee_payment p join family f on f.id = p.family_id
    where p.tenant_id = ${school()} and p.reverses is null and p.part_of is null and p.route in ('transfer', 'cheque')
      and p.paid_on <= (select max(to_on) from fee_bank_statement where tenant_id = ${school()})
      and not exists (select 1 from fee_payment r where r.reverses = p.id)
      and not exists (select 1 from fee_bank_match m where m.payment_id = p.id)
      and ${UNPROPOSED()}
    order by p.paid_on, p.id`;
}

export async function matched(): Promise<Matched[]> {
  return sql<Matched[]>`
    select m.id::text, l.id::text as "lineId", l.line_on::text as "lineOn", coalesce(fee_transfer_amount(m.payment_id), l.amount)::text as amount, l.amount::text as whole, l.narration, f.id::text as "familyId", ${LAST()} as last, m.matched_by as by, m.payment_id is null as aside, m.note
    from (select x.*, row_number() over (partition by x.payment_id is null order by x.created_at desc, x.id desc) as nth from fee_bank_match x where x.tenant_id = ${school()}) m join pii.fee_bank_line l on l.id = m.line_id
    left join fee_payment p on p.id = m.payment_id left join family f on f.id = p.family_id
    where ${NOT_LATER()} and (m.payment_id is null or m.nth <= 50) -- a line set aside is always listed: it can still become a fee
    order by m.created_at desc, m.id desc`;
}

export async function matchedCount(): Promise<number> {
  const [r] = await sql<{ n: number }[]>`select count(*)::int as n from fee_bank_match m where m.tenant_id = ${school()} and ${NOT_LATER()}`;
  return r.n;
}
