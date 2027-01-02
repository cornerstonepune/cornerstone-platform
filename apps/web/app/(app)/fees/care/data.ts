import { sql } from "@/lib/db";
import { engineGet, EngineDown } from "@/lib/engine";
import { school, today } from "@/lib/queries-coordinator";

// SO-care, the office's desk (/fees/care, frames 8–9; ADRs 0157, 0159; ticket #1137). Reads only: every number is the
// database's (`pii.parent_account` for what a family owes now, `care_booking` for a month's fee) or the engine's month
// (`GET /fees/care/{month}`, #1134). Names only through `pii.read_child` and `pii.parent`, for the 'everything' group.
// `school()` keeps every read to this school.

/** A parent's payment claim waiting for the office, oldest first. Money as the database's text. */
export type Claim = {
  id: string;
  sent: string; // the claim's created_at, school day, ISO
  familyId: string;
  parent: string; // the claiming parent's first and last name (pii.parent)
  relation: string | null;
  amount: string; // what the parent says they paid
  paidOn: string; // ISO
  reference: string;
  covers: string | null; // what the parent says it is for: school, transport or care (daycare and clubs); null: all of it (ADR 0296)
  owedNow: string; // what is owed of what it is for (daycare and clubs up to the end of next month), else pii.parent_account(parent).due_now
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
  slots: { weekday: number; start: string; end: string }[]; // the standing booking's days and times (care_booking_slot)
  fromOn: string | null; // the start date when the booking begins part-way through the month
  payment: "Paid" | "Checking" | "Not paid";
  bookingId: string; // the standing version, which the late-fee press names
  lateFee: string; // what a press would charge today: the database's number (`care_late_fee_due`), "0" when nothing is due
  notEnlisted: boolean; // unpaid after the 10th (ADR 0174)
  by: "parent" | "office"; // who made the standing version (care_booking.by_office), ADR 0248 item 4
  on: string; // the school day the standing version was made, ISO
  changed: boolean; // the standing version replaced an earlier answer this month (last month's hours shown to the parent are not one, ADR 0284)
};

/** One child's club place that covers the month (ADR 0248 item 5): who joined, when, and until when. */
export type ClubPlace = {
  childId: string;
  name: string;
  club: string;
  campus: string;
  days: number[]; // ISO weekdays the club meets
  times: string; // "15:00–16:00", or several joined by ", "
  fee: string; // club.monthly_fee
  by: "parent" | "office";
  on: string; // the school day the place was made, ISO
  until: string | null; // the last month (YYYY-MM), null: until stopped
};

export type Rate = { id: string; fromMonths: number; toMonths: number | null; rupees: string; from: string };
export type BookingWindow = { opens_on_day: number; closes_on_day: number; opens_at: string; closes_at: string; step_minutes: number };

/** The sentences a refusal may show: `?refused=` carries one of these keys, never free text. */
export const REFUSED: Record<string, string> = {
  note: "Say why: nothing was changed.",
  done: "That was already done: nothing was changed.",
  twin: "This reference is already on another family's payment. Nothing was recorded. Check it; if one transfer paid both families, tick the box and accept.",
  gone: "That claim was not found: nothing was changed.",
  amount: "The amount must be a number above 0: nothing was changed.",
  month: "A month is YYYY-MM. Nothing was changed.",
  child: "That child or campus was not found. Nothing was changed.",
  inactive: "That child is no longer on the roll; nothing was changed.",
  choose: "Give at least one day a start and an end, the start first. Nothing was changed.",
  hours: "Those times are outside the opening hours, the booking steps, or overlap. Nothing was changed.",
  start: "A booking starts inside its month and runs to its end. Nothing was changed.",
  plan: "No fee plan covers that month: add the school year first. Nothing was changed.",
  birthday: "The child has no birthday on record, so no age band. Nothing was changed.",
  norate: "No daycare rate fits this child's age in that month. Nothing was changed.",
  full: "That club is full for the month. Nothing was changed.",
  age: "The child is too young for that club. Nothing was changed.",
  nobooking: "There is no booking to cancel. Nothing was changed.",
  closed: "The booking window does not allow that change. Nothing was changed.",
  toolarge: "That rate is too large. Nothing was changed.",
  window: "The window opens and closes on days 1 to 28, opening first. Nothing was changed.",
  opening: "Opening hours must start before they end. Nothing was changed.",
  step: "A time is booked in 5, 10, 15, 30 or 60 minutes. Nothing was changed.",
  ages: "Ages are whole months, the upper one above the lower. Nothing was changed.",
  rate: "The rate must be a number above 0. Nothing was changed.",
  later: "A new rate starts from a month after this one. Nothing was changed.",
  late: "A late fee is for the booking that stands, a whole month's. Nothing was changed.",
  nolink: "That parent has no number of their own to send a link to. Nothing was made.",
  other: "The database refused that change. Nothing was changed.",
};

/** What a daycare press did, in words. */
export const SAID: Record<string, string> = { accepted: "Accepted.", joined: "Joined the club.", rejected: "Rejected.", booked: "Booking changed.", cancelled: "Booking cancelled.", rate: "Rate added.", window: "Booking window saved.", nolate: "No late fee due now." };

/** A database refusal (a raise, a value out of range, a broken constraint) as a REFUSED key; null for anything else (an
 *  outage, a schema or grant fault), which the caller rethrows. `booking`: the call was `care_book`, whose 42501 is a child off the roll. */
export function refusalOf(e: unknown, booking = false): string | null {
  const code = (e as { code?: string })?.code ?? "";
  if (booking && code === "42501") return "inactive";
  if (!/^(P0|22|23)/.test(code)) return null;
  const words = String((e as { message?: string })?.message ?? "");
  if (!booking && code === "22003") return "toolarge";
  if (!booking && code === "23505") return "done";
  if (/is full for/.test(words)) return "full";
  if (/ is from age /.test(words)) return "age";
  if (/no booking to cancel/.test(words)) return "nobooking";
  if (/no fee plan/.test(words)) return "plan";
  if (/no birthday/.test(words)) return "birthday";
  if (/no daycare rate/.test(words)) return "norate";
  if (/closed on|open on/.test(words)) return "closed";
  if (/daycare is open|minute steps|time range|overlap|Monday to Friday/.test(words)) return "hours";
  if (/starts inside|start date|early end/.test(words)) return "start";
  return "other";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The school's zone, read for this school only (the web role cannot call `internal.school_day`).
export const ZONE = () => sql`(select value #>> '{}' from config where tenant_id = ${school()} and key = 'school.time_zone')`;

// One claim's columns: the parent's name, what the family owes now (the database's number) and whether the reference was seen before.
const CLAIM = () => sql`
  cl.id::text, (cl.created_at at time zone ${ZONE()})::date::text as sent,
  p.family_id::text as "familyId", btrim(pp.first_name || ' ' || pp.last_name) as parent, nullif(p.relation, '') as relation,
  cl.covers, cl.amount::text, cl.paid_on::text as "paidOn", cl.reference,
  due.due_now::text as "owedNow", (due.due_now - cl.amount)::text as gap,
  (exists (select 1 from pii.payment_claim o where o.tenant_id = cl.tenant_id and o.id <> cl.id and lower(btrim(o.reference)) = lower(btrim(cl.reference)))
   or exists (select 1 from fee_payment fp where fp.tenant_id = cl.tenant_id and lower(btrim(fp.reference)) = lower(btrim(cl.reference))
              and coalesce(fp.part_of, fp.id) is distinct from cl.fee_payment_id)) as "usedBefore"`;
const FROM = () => sql`
  from pii.payment_claim cl
  join pii.parent pp on pp.parent_id = cl.parent_id
  join parent p on p.id = cl.parent_id
  cross join lateral (
    select case when cl.covers is not null
      then (select coalesce(sum(l.left_to_pay), 0) from fee_lines_left('infinity', cl.family_id) l
            where fee_covers(l.service) = cl.covers
              and l.due_on < case when cl.covers = 'care' then (date_trunc('month', ${today()}::date) + interval '2 months')::date else ${today()}::date + 1 end)
      else (select a.due_now from pii.parent_account(cl.parent_id) a) end as due_now) due`;

/** The school's submitted claims, or one family's, oldest first. */
export async function claimsToCheck(family?: string): Promise<Claim[]> {
  return sql<Claim[]>`select ${CLAIM()} ${FROM()} where cl.tenant_id = ${school()} and cl.status = 'submitted' and (${family ?? null}::uuid is null or cl.family_id = ${family ?? null}::uuid) order by cl.created_at, cl.id`;
}

/** One claim of this school, any status, or null (never another school's). */
export async function claim(id: string): Promise<(Claim & { status: string; reason: string | null }) | null> {
  if (!UUID.test(id)) return null;
  const [r] = await sql<(Claim & { status: string; reason: string | null })[]>`
    select ${CLAIM()}, cl.status, cl.reason ${FROM()} where cl.tenant_id = ${school()} and cl.id = ${id}`;
  return r ?? null;
}

type EngineRow = { child_id: string; campus: string; week: string; hours_a_day: string | number; fee: string | number; payment: Booking["payment"]; booking_id: string; late_fee: string | number; not_enlisted: boolean };

/** The month's bookings (`month` is YYYY-MM): the engine's rows with names; and the children not rebooked. */
export async function bookings(month: string, actor: string): Promise<{ rows: Booking[]; notRebooked: { id: string; name: string }[] }> {
  const res = await engineGet(`/fees/care/${month}?actor=${encodeURIComponent(actor)}`);
  if (!res.ok) throw new EngineDown("The engine could not give this month's bookings. Try again in a minute.");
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
  const kept = m.rows.filter((r) => names.has(r.child_id));
  // each child's standing booking: the latest version of this month that is not superseded, with its slots
  const slots = new Map<string, { slots: Booking["slots"]; fromOn: string | null }>();
  if (kept.length) {
    const found = await sql<{ child: string; weekday: number; start: string; end: string; from_on: string; first: string }[]>`
      select b.child_id::text as child, s.weekday, to_char(s.starts_at, 'HH24:MI') as start, to_char(s.ends_at, 'HH24:MI') as "end",
             s.from_on::text
      from care_booking b join care_booking_slot s on s.booking_id = b.id and s.tenant_id = b.tenant_id
      where b.tenant_id = ${school()} and b.month = ${month + "-01"}::date and b.status = 'booked'
        and b.child_id in ${sql(kept.map((r) => r.child_id))}
        and not exists (select 1 from care_booking n where n.supersedes = b.id)
      order by s.weekday, s.starts_at`;
    for (const f of found) {
      const e = slots.get(f.child) ?? { slots: [], fromOn: f.from_on === `${month}-01` ? null : f.from_on };
      e.slots.push({ weekday: f.weekday, start: f.start, end: f.end });
      slots.set(f.child, e);
    }
  }
  // who made each standing version and when: the office sees a parent's new or changed booking at a glance
  const made = new Map<string, { by: Booking["by"]; on: string; changed: boolean }>();
  if (kept.length) {
    const found = await sql<{ child: string; office: boolean; on: string; changed: boolean }[]>`
      select b.child_id::text as child, b.by_office as office, (b.created_at at time zone ${ZONE()})::date::text as "on",
             exists (select 1 from care_booking o where o.id = b.supersedes and o.status <> 'proposed') as changed
      from care_booking b
      where b.tenant_id = ${school()} and b.month = ${month + "-01"}::date and b.status = 'booked'
        and b.child_id in ${sql(kept.map((r) => r.child_id))}
        and not exists (select 1 from care_booking n where n.supersedes = b.id)`;
    for (const f of found) made.set(f.child, { by: f.office ? "office" : "parent", on: f.on, changed: f.changed });
  }
  return {
    rows: kept.map((r) => ({ ...(made.get(r.child_id) ?? { by: "office" as const, on: "", changed: false }), childId: r.child_id, name: names.get(r.child_id)!, campus: r.campus, week: r.week, hoursADay: String(r.hours_a_day), fee: String(r.fee), slots: slots.get(r.child_id)?.slots ?? [], fromOn: slots.get(r.child_id)?.fromOn ?? null, payment: r.payment, bookingId: r.booking_id, lateFee: String(r.late_fee), notEnlisted: r.not_enlisted })),
    notRebooked: m.not_rebooked.flatMap((i) => (names.has(i) ? [{ id: i, name: names.get(i)! }] : [])),
  };
}

/** A child whose last month's week or club waits for the parent to book it (ADR 0284): nothing is booked or charged. `family`: only its children. */
export type Waiting = { childId: string; name: string; campus: string; slots: Booking["slots"]; clubs: { id: string; name: string }[]; /** those with a number to message */ parents: { id: string; first: string }[] };
export async function waitingForParents(month: string, actor: string, family?: string): Promise<Waiting[]> {
  const first = `${month}-01`;
  return sql<Waiting[]>`
    with weeks as (
      select b.child_id, c.name as campus, jsonb_agg(jsonb_build_object('weekday', s.weekday, 'start', to_char(s.starts_at, 'HH24:MI'), 'end', to_char(s.ends_at, 'HH24:MI')) order by s.weekday, s.starts_at) as slots
      from care_booking b join campus c on c.id = b.campus_id join care_booking_slot s on s.booking_id = b.id
      where b.tenant_id = ${school()} and not exists (select 1 from care_booking n where n.supersedes = b.id)
        and ((b.month = ${first}::date and b.status = 'proposed')
             or (b.month = (${first}::date - interval '1 month')::date and b.status = 'booked'
                 and not exists (select 1 from care_booking t where t.child_id = b.child_id and t.month = ${first}::date)))
      group by b.child_id, c.name
    ), had as (
      select p.child_id, min(c.name) as campus, jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.name) as clubs
      from club_place p join club k on k.id = p.club_id and k.active join campus c on c.id = k.campus_id -- a club the school stopped waits for nobody
      where p.tenant_id = ${school()} and p.from_month = ${first}::date and p.to_month < p.from_month
        and not exists (select 1 from club_place o where o.club_id = p.club_id and o.child_id = p.child_id and o.from_month <= ${first}::date and (o.to_month is null or o.to_month >= ${first}::date))
      group by p.child_id
    )
    select c.id::text as "childId", btrim(n.first_name || ' ' || n.last_name) as name, coalesce(w.campus, h.campus) as campus,
           coalesce(w.slots, '[]'::jsonb) as slots, coalesce(h.clubs, '[]'::jsonb) as clubs,
           coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'first', pp.first_name) order by p.created_at, p.id)
                     from family_child fc join parent p on p.family_id = fc.family_id join pii.parent pp on pp.parent_id = p.id
                     where fc.child_id = c.id and length(regexp_replace(coalesce(pp.phone, ''), '\\D', '', 'g')) >= 10), '[]'::jsonb) as parents
    from weeks w full join had h on h.child_id = w.child_id join child c on c.id = coalesce(w.child_id, h.child_id) and c.active
      and (${family ?? null}::uuid is null or c.id in (select fc.child_id from family_child fc where fc.family_id = ${family ?? null}::uuid))
    cross join lateral pii.read_child(c.id, ${actor}) n
    order by 2, 1`;
}

/** The club places that cover the month (`month` is YYYY-MM), newest first, with names (ADR 0248 item 5). */
export async function clubPlaces(month: string, actor: string): Promise<ClubPlace[]> {
  const rows = await sql<(Omit<ClubPlace, "name" | "by"> & { joinedBy: string })[]>`
    select p.child_id::text as "childId", k.name as club, c.name as campus, k.monthly_fee::text as fee, p.joined_by as "joinedBy",
           (p.created_at at time zone ${ZONE()})::date::text as "on", to_char(p.to_month, 'YYYY-MM') as until,
           coalesce((select array_agg(distinct s.weekday order by s.weekday) from club_session s where s.club_id = k.id), '{}') as days,
           coalesce((select string_agg(distinct to_char(s.starts_at, 'HH24:MI') || '–' || to_char(s.ends_at, 'HH24:MI'), ', ') from club_session s where s.club_id = k.id), '') as times
    from club_place p join club k on k.id = p.club_id join campus c on c.id = k.campus_id
    where p.tenant_id = ${school()} and p.from_month <= ${month + "-01"}::date and (p.to_month is null or p.to_month >= ${month + "-01"}::date)
    order by p.created_at desc, p.id`;
  const ids = [...new Set(rows.map((r) => r.childId))];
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
  return rows.flatMap(({ joinedBy, ...r }) => (names.has(r.childId) ? [{ ...r, name: names.get(r.childId)!, by: joinedBy.startsWith("parent ") ? ("parent" as const) : ("office" as const) }] : []));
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

/** The month being booked, as YYYY-MM: this month while the school keeps it open after it has begun (config `care.late_close`), else the next one. */
export async function bookingMonth(): Promise<string> {
  const [r] = await sql<{ m: string }[]>`
    select to_char(case when (l.value ->> to_char(d.today, 'YYYY-MM'))::date >= d.today then d.today else (date_trunc('month', d.today) + interval '1 month')::date end, 'YYYY-MM') as m
    from (select (now() at time zone ${ZONE()})::date as today) d left join config l on l.tenant_id = ${school()} and l.key = 'care.late_close'`;
  return r.m;
}
