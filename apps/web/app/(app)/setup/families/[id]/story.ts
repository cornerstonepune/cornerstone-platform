import { ZONE } from "@/app/(app)/fees/care/data";
import { sql } from "@/lib/db";
import { coversOf, type Covers, type FeeService } from "@/lib/fee-services";
import type { FormStatus } from "@/lib/joining-form";
import { school, today } from "@/lib/queries-coordinator";

// What happened with one family, and what waits (ADR 0334): the reads the family's page needs beside its fees, its tickets and its messages.
// Reads only, and no name: a child is said by the first name the page already holds.

export type Unsent = { id: string; family: string; receipt: string; amount: number; on: string; covers: string | null };
/** The family's receipts (every family's, with none named) of the last 30 days that nobody has sent: no chat opened with it and no email gone or waiting. */
export const receiptsToSend = (family?: string) => sql<Unsent[]>`
  select p.id::text, p.family_id::text as family, p.receipt_no as receipt, p.amount::float8 as amount, p.paid_on::text as on, p.covers from fee_payment p
  where (${family ?? null}::uuid is null or p.family_id = ${family ?? null}::uuid) and p.tenant_id = ${school()} and p.receipt_no is not null and p.reverses is null and p.created_at > now() - interval '30 days'
    and not exists (select 1 from fee_payment r where r.reverses = p.id)
    and not exists (select 1 from fee_receipt_send s where s.payment_id = p.id and s.state <> 'failed')
  order by p.paid_on, p.created_at, p.receipt_seq, p.id`;

// What counts as waiting, once: Open now on the family's page and the list of families both ask here.
/** An invoice sent on a day, for these services (none named: all), is the one for what has been late since `since`. */
export const cameBefore = (sent: { on: string; covers: Covers | null }, since: string, late: readonly FeeService[]) => sent.on >= since && (!sent.covers || late.every((s) => coversOf(s) === sent.covers));
/** A child's onboarding form waits: asked for and not signed, or the child is new and it was never sent. */
export const formWaits = (form: FormStatus | undefined, intake: string | null) => (form ? !form.signed_at : intake === "new");

export type Told = { id: string; at: string; kind: "pay" | "link" | "receipt"; parent: string; receipt: string | null; way: string; by: string; /** an invoice: the day it asks up to, and for which of the three (null: all) */ upto: string | null; covers: Covers | null };
/** Each time the office opened a parent's chat from here (a fee message, their own link, a receipt), or a receipt went by email, newest first. */
export const toldFamily = (family: string) => sql<Told[]>`
  with of as (select id from parent where family_id = ${family} and tenant_id = ${school()})
  select * from (
    select l.id::text, l.created_at as t, (l.created_at at time zone ${ZONE()})::text as at, 'pay' as kind, l.parent_id::text as parent, null::text as receipt, 'whatsapp' as way, l.made_by as by, l.upto::text as upto, l.covers
    from parent_pay_link l join of on of.id = l.parent_id
    union all
    select w.id::text, x.t, (x.t at time zone ${ZONE()})::text, 'link', w.parent_id::text, null, 'whatsapp', w.made_by, null, null
    from parent_wa_link w join of on of.id = w.parent_id cross join lateral (select coalesce(w.sent_at, w.created_at) as t) x where w.made_by is not null
    union all
    select s.id::text, s.created_at, (s.created_at at time zone ${ZONE()})::text, 'receipt', s.parent_id::text, p.receipt_no, s.channel, s.asked_by, null, null
    from fee_receipt_send s join of on of.id = s.parent_id join fee_payment p on p.id = s.payment_id where s.state <> 'failed'
  ) q order by t desc limit 60`;

export type Booked = { id: string; at: string; month: string; child: string; status: "booked" | "cancelled"; hours: number; fee: number; office: boolean; by: string };
/** Each booking of daycare made, changed or cancelled for the family's children, newest first. */
export const daycareOf = (family: string) => sql<Booked[]>`
  select b.id::text, (b.created_at at time zone ${ZONE()})::text as at, to_char(b.month, 'YYYY-MM') as month, b.child_id::text as child, b.status,
         b.hours_a_day::float8 as hours, b.fee::float8 as fee, b.by_office as office, b.recorded_by as by
  from care_booking b join family_child fc on fc.child_id = b.child_id
  where fc.family_id = ${family} and b.tenant_id = ${school()} and b.status in ('booked', 'cancelled') order by b.created_at desc, b.id limit 40`;

export type Club = { id: string; at: string; child: string; club: string; clubId: string; from: string; until: string | null; by: string };
/** Each club place of the family's children, newest first; a place that never began (last month's, still to be asked about) is none. */
export const clubsOf = (family: string) => sql<Club[]>`
  select p.id::text, (p.created_at at time zone ${ZONE()})::text as at, p.child_id::text as child, k.name as club, k.id::text as "clubId",
         to_char(p.from_month, 'YYYY-MM') as from, to_char(p.to_month, 'YYYY-MM') as until, p.joined_by as by
  from club_place p join club k on k.id = p.club_id join family_child fc on fc.child_id = p.child_id
  where fc.family_id = ${family} and p.tenant_id = ${school()} and (p.to_month is null or p.to_month >= p.from_month) order by p.created_at desc, p.id limit 40`;

export type Week = { child: string; month: string; campus: string; from: string | null; slots: { weekday: number; start: string; end: string }[]; booking: string; /** what a press would charge today for paying the month late (ADR 0174) */ lateFee: number };
/** The daycare weeks that stand for the family's children, from this month on and in `also` (YYYY-MM): what Change opens with. */
export const weeksOf = (family: string, also?: string) => sql<Week[]>`
  -- the late fee is asked only of a booking that stands: the rule refuses any other
  with w as materialized (
  select b.id, b.child_id::text as child, to_char(b.month, 'YYYY-MM') as month, c.name as campus, nullif(min(s.from_on), b.month)::text as from,
         jsonb_agg(jsonb_build_object('weekday', s.weekday, 'start', to_char(s.starts_at, 'HH24:MI'), 'end', to_char(s.ends_at, 'HH24:MI')) order by s.weekday, s.starts_at) as slots
  from care_booking b join family_child fc on fc.child_id = b.child_id join campus c on c.id = b.campus_id join care_booking_slot s on s.booking_id = b.id
  where fc.family_id = ${family} and b.tenant_id = ${school()} and b.status = 'booked' and (b.month >= date_trunc('month', ${today()})::date or b.month = ${also ? `${also}-01` : null}::date)
    and not exists (select 1 from care_booking n where n.supersedes = b.id)
  group by b.id, b.child_id, b.month, c.name)
  select w.child, w.month, w.campus, w.from, w.slots, w.id::text as booking, care_late_fee_due(${school()}, w.id, ${today()})::float8 as "lateFee" from w order by w.month`;

/** The clubs a child can join, by name. */
export const clubsRunning = () => sql<{ id: string; name: string }[]>`select id::text, name from club where tenant_id = ${school()} and active order by name`;

/** Who did it, as the school says it: the staff member's name for their sign-in, "a parent" for the parent's own press, "the school" for a load. */
export async function namer(): Promise<(by: string | null | undefined) => string> {
  const staff = new Map((await sql<{ email: string; name: string }[]>`select lower(email) as email, name from public.staff_list(${process.env.TENANT_SLUG ?? "cornerstone-pune"}) where email is not null`).map((s) => [s.email, s.name]));
  return (by) => {
    const said = (by ?? "").trim();
    if (/^parent\b/i.test(said)) return "A parent";
    return staff.get(said.toLowerCase()) ?? (said.includes("@") ? said.split("@")[0] : said && [...staff.values()].includes(said) ? said : "The school");
  };
}
