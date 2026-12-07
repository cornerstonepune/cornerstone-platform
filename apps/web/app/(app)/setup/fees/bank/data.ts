import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";

// Bank tally (School-OS F2, ADR 0144 item 8). Counts read no names; a family's last name is read through `pii.parent` only for the rows shown.
export type Proposed = { id: string; lineOn: string; amount: string; narration: string; payId: string; last: string | null; route: string; paidOn: string; reference: string | null };
export type NoPayment = { id: string; lineOn: string; amount: string; narration: string };
export type NotInBank = { id: string; familyId: string; last: string | null; paidOn: string; route: string; reference: string | null; amount: string };
export type Matched = { id: string; lineOn: string; amount: string; narration: string; last: string | null; by: string; aside: boolean; note: string | null };
export type Tally = { latest: string | null; lines: number; matched: number; aside: number; proposed: number; noPayment: number; transfers: number };

const LAST = sql`(select pp.last_name from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = f.id order by p.created_at, p.id limit 1)`;

export async function tally(): Promise<Tally> {
  const [r] = await sql<Tally[]>`
    select (select max(to_on)::text from fee_bank_statement where tenant_id = ${school()}) as latest,
           (select count(*)::int from pii.fee_bank_line where tenant_id = ${school()}) as lines,
           (select count(*)::int from fee_bank_match where tenant_id = ${school()} and payment_id is not null) as matched,
           (select count(*)::int from fee_bank_match where tenant_id = ${school()} and payment_id is null) as aside,
           (select count(*)::int from pii.fee_bank_line l where l.tenant_id = ${school()} and l.proposed_payment_id is not null
              and not exists (select 1 from fee_bank_match m where m.line_id = l.id)) as proposed,
           (select count(*)::int from pii.fee_bank_line l where l.tenant_id = ${school()} and l.proposed_payment_id is null
              and not exists (select 1 from fee_bank_match m where m.line_id = l.id)) as "noPayment",
           (select count(*)::int from fee_payment p
             where p.tenant_id = ${school()} and p.reverses is null and p.route in ('transfer', 'cheque')
               and p.paid_on <= (select max(to_on) from fee_bank_statement where tenant_id = ${school()})
               and not exists (select 1 from fee_payment r where r.reverses = p.id)
               and not exists (select 1 from fee_bank_match m where m.payment_id = p.id)) as transfers`;
  return r;
}

export async function proposed(): Promise<Proposed[]> {
  return sql<Proposed[]>`
    select l.id::text, l.line_on::text as "lineOn", l.amount::text, l.narration, p.id::text as "payId", ${LAST} as last, p.route, p.paid_on::text as "paidOn", p.reference
    from pii.fee_bank_line l join fee_payment p on p.id = l.proposed_payment_id join family f on f.id = p.family_id
    where l.tenant_id = ${school()} and not exists (select 1 from fee_bank_match m where m.line_id = l.id)
    order by l.line_on, l.created_at, l.id`;
}

export async function noPayment(): Promise<NoPayment[]> {
  return sql<NoPayment[]>`
    select l.id::text, l.line_on::text as "lineOn", l.amount::text, l.narration from pii.fee_bank_line l
    where l.tenant_id = ${school()} and l.proposed_payment_id is null and not exists (select 1 from fee_bank_match m where m.line_id = l.id)
    order by l.line_on, l.created_at, l.id`;
}

export async function notInBank(): Promise<NotInBank[]> {
  return sql<NotInBank[]>`
    select p.id::text, f.id::text as "familyId", ${LAST} as last, p.paid_on::text as "paidOn", p.route, p.reference, p.amount::text
    from fee_payment p join family f on f.id = p.family_id
    where p.tenant_id = ${school()} and p.reverses is null and p.route in ('transfer', 'cheque')
      and p.paid_on <= (select max(to_on) from fee_bank_statement where tenant_id = ${school()})
      and not exists (select 1 from fee_payment r where r.reverses = p.id)
      and not exists (select 1 from fee_bank_match m where m.payment_id = p.id)
    order by p.paid_on, p.id`;
}

export async function matched(): Promise<Matched[]> {
  return sql<Matched[]>`
    select m.id::text, l.line_on::text as "lineOn", l.amount::text, l.narration, ${LAST} as last, m.matched_by as by, m.payment_id is null as aside, m.note
    from fee_bank_match m join pii.fee_bank_line l on l.id = m.line_id
    left join fee_payment p on p.id = m.payment_id left join family f on f.id = p.family_id
    where m.tenant_id = ${school()}
    order by l.line_on desc, m.created_at desc, m.id`;
}
