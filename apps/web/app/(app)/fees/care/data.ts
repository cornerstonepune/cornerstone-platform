import { sql } from "@/lib/db";
import { engineGet } from "@/lib/engine";
import { school } from "@/lib/queries-coordinator";

// SO-care, the office's desk (/fees/care, frames 8–9; ADRs 0157, 0159; ticket #1137). Reads only: every number is the
// database's (`pii.parent_account` for what a family owes now, `care_booking` for a month's fee) or the engine's month
// (`GET /fees/care/{month}`, #1134). Names only through `pii.read_child` and `pii.parent`, for the 'everything' group.
// `school()` keeps every read to this school.

/** A parent's payment claim waiting for the office, oldest first. Money as the database's text. */
export type Claim = {
  id: string;
  sent: string; // the claim's created_at, school day, ISO
  parent: string; // the claiming parent's first and last name (pii.parent)
  relation: string | null;
  amount: string; // what the parent says they paid
  paidOn: string; // ISO
  reference: string;
  owedNow: string; // pii.parent_account(parent).due_now
  usedBefore: boolean; // the reference is on another claim or a fee_payment of this school
  gap: string; // owedNow - amount, the database's number (negative: claimed more than owed)
};

/** One child's standing booking for the month, from the engine's month, with the child's name. */
export type Booking = {
  childId: string;
  name: string;
  campus: string;
  week: string;
  hoursADay: string;
  fee: string;
  payment: "Paid" | "Checking" | "Not paid";
};

export type Rate = { id: string; fromMonths: number; toMonths: number | null; rupees: string; from: string };
export type BookingWindow = { opens_on_day: number; closes_on_day: number; opens_at: string; closes_at: string; step_minutes: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The school's zone, read for this school only (the web role cannot call `internal.school_day`).
export const ZONE = () => sql`(select value #>> '{}' from config where tenant_id = ${school()} and key = 'school.time_zone')`;

// One claim's columns: the parent's name, what the family owes now (the database's number) and whether the reference was seen before.
const CLAIM = () => sql`
  cl.id::text, (cl.created_at at time zone ${ZONE()})::date::text as sent,
  btrim(pp.first_name || ' ' || pp.last_name) as parent, nullif(p.relation, '') as relation,
  cl.amount::text, cl.paid_on::text as "paidOn", cl.reference,
  due.due_now::text as "owedNow", (due.due_now - cl.amount)::text as gap,
  (exists (select 1 from pii.payment_claim o where o.tenant_id = cl.tenant_id and o.id <> cl.id and lower(btrim(o.reference)) = lower(btrim(cl.reference)))
   or exists (select 1 from fee_payment fp where fp.tenant_id = cl.tenant_id and lower(btrim(fp.reference)) = lower(btrim(cl.reference))
              and fp.id is distinct from cl.fee_payment_id)) as "usedBefore"`;
const FROM = () => sql`
  from pii.payment_claim cl
  join pii.parent pp on pp.parent_id = cl.parent_id
  join parent p on p.id = cl.parent_id
  cross join lateral (select due_now from pii.parent_account(cl.parent_id)) due`;

/** The school's submitted claims, oldest first. */
export async function claimsToCheck(): Promise<Claim[]> {
  return sql<Claim[]>`select ${CLAIM()} ${FROM()} where cl.tenant_id = ${school()} and cl.status = 'submitted' order by cl.created_at, cl.id`;
}

/** One claim of this school, any status, or null (never another school's). */
export async function claim(id: string): Promise<(Claim & { status: string; reason: string | null }) | null> {
  if (!UUID.test(id)) return null;
  const [r] = await sql<(Claim & { status: string; reason: string | null })[]>`
    select ${CLAIM()}, cl.status, cl.reason ${FROM()} where cl.tenant_id = ${school()} and cl.id = ${id}`;
  return r ?? null;
}

type EngineRow = { child_id: string; campus: string; week: string; hours_a_day: string | number; fee: string | number; payment: Booking["payment"] };

/** The month's bookings (`month` is YYYY-MM): the engine's rows with names; and the children not rebooked. */
export async function bookings(month: string, actor: string): Promise<{ rows: Booking[]; notRebooked: string[] }> {
  const res = await engineGet(`/fees/care/${month}?actor=${encodeURIComponent(actor)}`);
  if (!res.ok) return { rows: [], notRebooked: [] };
  const m = (await res.json()) as { rows: EngineRow[]; not_rebooked: string[] };
  const ids = [...new Set([...m.rows.map((r) => r.child_id), ...m.not_rebooked])].filter((i) => UUID.test(i));
  const names = new Map(
    ids.length
      ? (
          await sql<{ id: string; name: string }[]>`
            select c.id::text, btrim(n.first_name || ' ' || n.last_name) as name from child c
            cross join lateral pii.read_child(c.id, ${actor}) n
            where c.tenant_id = ${school()} and c.id in ${sql(ids)}`
        ).map((r) => [r.id, r.name])
      : [],
  );
  return {
    rows: m.rows.flatMap((r) => (names.has(r.child_id) ? [{ childId: r.child_id, name: names.get(r.child_id)!, campus: r.campus, week: r.week, hoursADay: String(r.hours_a_day), fee: String(r.fee), payment: r.payment }] : [])),
    notRebooked: m.not_rebooked.flatMap((i) => (names.has(i) ? [names.get(i)!] : [])),
  };
}

/** The rate card as rows, newest first, and the booking window (config `care.booking_window`). */
export async function rates(): Promise<{ rates: Rate[]; window: BookingWindow | null }> {
  const [list, [w]] = await Promise.all([
    sql<Rate[]>`
      select id::text, from_months as "fromMonths", to_months as "toMonths", rupees_per_daily_hour::text as rupees, to_char(effective_from, 'YYYY-MM') as "from"
      from care_rate where tenant_id = ${school()} order by effective_from desc, from_months`,
    sql<{ value: BookingWindow }[]>`select value from config where tenant_id = ${school()} and key = 'care.booking_window'`,
  ]);
  return { rates: list, window: w?.value ?? null };
}

/** The month after the school's today, as YYYY-MM: the month the office books next. */
export async function nextMonth(): Promise<string> {
  const [r] = await sql<{ m: string }[]>`select to_char(date_trunc('month', now() at time zone ${ZONE()}) + interval '1 month', 'YYYY-MM') as m`;
  return r.m;
}
