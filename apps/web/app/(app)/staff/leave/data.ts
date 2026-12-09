// Leave and cover (SO-leave, ADR 0167): what /staff/leave reads. Requests through `leave_request` (the person's own, or
// every one for a person who decides), gaps through `leave_gaps`; names through `staffList()` (the one door to the staff's
// names, `staff_list`), class words from `grades()` + the section. Writes live in actions.ts, through the four functions.
import { sql } from "@/lib/db";
import { grades, staffList } from "@/lib/queries";
import { school, today } from "@/lib/queries-coordinator";

export const KINDS = ["sick", "personal", "family", "training", "other"] as const;
export const PARTS = ["whole", "first_half", "second_half"] as const;
/** A real calendar day as YYYY-MM-DD: it must survive a round trip through a UTC date (2026-02-30 does not). */
export const realDay = (d: string | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
export type Request = { id: string; staff_id: string; from_on: string; to_on: string; part: string; kind: string; note: string | null; status: string; reason: string | null; days: number };
export type Gap = { on: string; class_id: string; class_name: string; away_id: string; away: string; lessons: number; covered: string[]; coveredIds: string[] };

const DECIDERS = ["coordinator", "deputy_coordinator", "head", "founder"];
/** Weekdays in the request (a half day is half of one), as the school counts days away. */
const REQUEST = (where: ReturnType<typeof sql>) => sql<Request[]>`
  select r.id::text, r.staff_id::text, r.from_on::text, r.to_on::text, r.part, r.kind, r.note, r.status, r.reason,
    (select count(*) from generate_series(r.from_on, r.to_on, interval '1 day') d where extract(isodow from d) < 6)::float
      / case when r.part = 'whole' then 1 else 2 end as days
  from leave_request r where r.tenant_id = ${school()} and ${where} order by r.created_at desc`;

export const myRequests = (me: string) => REQUEST(sql`r.staff_id = ${me}::uuid`);
export async function oneRequest(id: string): Promise<Request | null> {
  return (await REQUEST(sql`r.id = ${id}::uuid`))[0] ?? null;
}
/** Waiting requests of others, soonest first (from_on). */
export async function waitingOthers(me: string): Promise<Request[]> {
  return (await REQUEST(sql`r.status = 'waiting' and r.staff_id <> ${me}::uuid`)).sort((a, b) => a.from_on.localeCompare(b.from_on));
}

/** As `leave_decide` reads it: the person's own role, or a grant of one of the four in force today. */
export async function mayDecide(me: string): Promise<boolean> {
  const [row] = await sql<{ ok: boolean }[]>`
    select exists (select 1 from staff s where s.id = ${me}::uuid and s.tenant_id = ${school()} and s.active and s.role_code = any(${DECIDERS}))
        or exists (select 1 from staff_role_grant g join staff s on s.id = g.staff_id and s.active and s.tenant_id = ${school()}
                   where g.staff_id = ${me}::uuid and g.tenant_id = ${school()} and g.role_code = any(${DECIDERS})
                   and g.valid_from <= ${today()} and (g.valid_to is null or g.valid_to >= ${today()})) as ok`;
  return row?.ok ?? false;
}

/** The next 10 school days (Monday to Friday) from today. */
export async function stripDays(): Promise<string[]> {
  const rows = await sql<{ d: string }[]>`
    select d::date::text as d from generate_series(${today()}, ${today()} + 20, interval '1 day') d
    where extract(isodow from d) < 6 order by d limit 10`;
  return rows.map((r) => r.d);
}

export async function names(): Promise<Map<string, string>> {
  return new Map((await staffList()).map((s) => [s.id ?? "", s.name]));
}

/** Every gap from `from` to `to`, with class and people in words. */
export async function gaps(from: string, to: string): Promise<Gap[]> {
  const [rows, who, g, classes] = await Promise.all([
    sql<{ on_date: string; class_id: string; away_staff_id: string; lessons: number; covered_by: string[] }[]>`
      select on_date::text, class_id::text, away_staff_id::text, lessons, covered_by::text[] as covered_by
      from leave_gaps(${school()}, ${from}::date, ${to}::date)`,
    names(),
    grades(),
    sql<{ id: string; grade_code: string; section: string }[]>`select id::text, grade_code, section from school_class where tenant_id = ${school()}`,
  ]);
  const cls = new Map(classes.map((c) => [c.id, `${g.name(c.grade_code)} ${c.section}`]));
  return rows.map((r) => ({
    on: r.on_date,
    class_id: r.class_id,
    class_name: cls.get(r.class_id) ?? "a class",
    away_id: r.away_staff_id,
    away: who.get(r.away_staff_id) ?? "someone",
    lessons: r.lessons,
    covered: [...new Set(r.covered_by)].map((s) => who.get(s) ?? "someone"),
    coveredIds: [...new Set(r.covered_by)],
  }));
}

/** Who can be named cover on a day: active staff with no approved leave covering it. */
export async function cover(on: string): Promise<{ id: string; name: string }[]> {
  const away = new Set((await sql<{ id: string }[]>`select staff_id::text as id from leave_request where tenant_id = ${school()} and status = 'approved' and from_on <= ${on}::date and to_on >= ${on}::date`).map((r) => r.id));
  return [...(await names())].filter(([id]) => id && !away.has(id)).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function className(id: string): Promise<string> {
  const [c] = await sql<{ grade_code: string; section: string }[]>`select grade_code, section from school_class where id = ${id}::uuid and tenant_id = ${school()}`;
  return c ? `${(await grades()).name(c.grade_code)} ${c.section}` : "the class";
}
