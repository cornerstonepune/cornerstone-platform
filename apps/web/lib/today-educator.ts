// Today for an educator (ADR 0263, the "Console by role" map Nimish OK'd 19 Dec 2026): the reads the one scroll needs beyond My day's own.
// A period's number as the school says it (P1, P2: the lessons of a grade's day counted in order, fixed slots like Circle Time or Lunch
// not counted); which children of her classes have notes to support or a red note still open (counts only, through the child page's
// door, ADR 0240); and children in today for a leader's figures. Each read may fail alone: the page says so.
import { inSchoolOrder } from "@/lib/class-grades";
import type { Me } from "@/lib/children-reads";
import { sql } from "@/lib/db";
import { seesClass } from "@/lib/reach";
import { school } from "@/lib/queries-coordinator";

/** P-numbers by period id: the period's place among the grade's non-fixed periods of the same version, in time order. */
export async function periodNumbers(ids: readonly string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  try {
    const rows = await sql<{ id: string; n: number }[]>`
      select x.id::text, x.n::int from (
        select p.id, row_number() over (partition by p.tenant_id, p.grade_code, p.valid_from order by p.starts_at) as n
        from period p
        where not p.fixed and (p.tenant_id, p.grade_code) in (select q.tenant_id, q.grade_code from period q where q.id = any(${[...ids]}::uuid[]))
      ) x where x.id = any(${[...ids]}::uuid[])`;
    return new Map(rows.map((r) => [r.id, r.n]));
  } catch {
    return new Map();
  }
}

export type Support = { red: number; amber: number };

/** For children of her classes: red notes whose follow-up is still open, and notes "to support" in the last six weeks. Read through the
 *  child page's own door (`observations_of`, ADR 0240: it checks she may see each child and keeps each note's latest version), in one
 *  round trip; only counts leave the database query. Null when the read fails (a child outside her reach makes the door refuse). */
/** Of these children, those the person may read notes on: the same rule `observations_of` checks (reach `learning`), so one child on
 *  the register but outside it (an enrolment ending today, a class seen only through its tickets) never blanks the rest, and the Note
 *  picker offers only children a note can be saved for. Empty when the read fails. */
export async function reachable(children: readonly string[]): Promise<Set<string>> {
  if (!children.length) return new Set();
  try {
    const rows = await sql<{ id: string }[]>`
      select c.id::text from unnest(${[...children]}::uuid[]) c(id)
      where public.my_reach('learning') = 'all' or (public.my_reach('learning') = 'own' and c.id = any(public.my_ids('learning', 'child')))`;
    return new Set(rows.map((r) => r.id));
  } catch {
    return new Set();
  }
}

/** Every child the person may write a note about, by class in the school's order (New, Note about a child: ADR 0293). */
export async function kidsForNotes(me: Me): Promise<{ id: string; name: string; klass: string }[]> {
  const kids = await sql<{ id: string; class_id: string; klass: string; first_name: string | null; last_name: string | null }[]>`
    select c.id::text, c.class_id::text, k.label as klass, n.first_name, n.last_name
    from child_now c join school_class k on k.id = c.class_id cross join lateral pii.read_child(c.id, ${me.email}) n
    where c.active and ${seesClass(me, sql`c.section`)} order by n.first_name, n.last_name`;
  const may = await reachable(kids.map((k) => k.id));
  const mine = kids.filter((k) => k.first_name && may.has(k.id)).map((k) => ({ id: k.id, classId: k.class_id, klass: k.klass, name: [k.first_name, k.last_name].filter(Boolean).join(" ") }));
  const classes = await inSchoolOrder([...new Map(mine.map((k) => [k.classId, k.klass]))], ([id]) => id, ([, label]) => label);
  return classes.flatMap(([id]) => mine.filter((k) => k.classId === id).map(({ id: child, name, klass }) => ({ id: child, name, klass })));
}

export async function supportOf(children: readonly string[], today: string): Promise<Map<string, Support> | null> {
  if (!children.length) return new Map();
  try {
    const rows = await sql<{ child: string; red: number; amber: number }[]>`
      select c.id::text as child, s.red, s.amber
      from unnest(${[...children]}::uuid[]) c(id)
      cross join lateral (
        select count(*) filter (where o.follow_up = 'open')::int as red,
               count(*) filter (where o.signal = 'amber' and o.observed_on >= ${today}::date - 42)::int as amber
        from public.observations_of(c.id) o
      ) s
      where s.red > 0 or s.amber > 0`;
    return new Map(rows.map((r) => [r.child, { red: r.red, amber: r.amber }]));
  } catch {
    return null;
  }
}

/** Children in today by the school's attendance file (the gate; care programmes left out), for a leader's figures. Null with no file for the day. */
export async function inToday(on: string): Promise<{ here: number; of: number } | null> {
  try {
    const [r] = await sql<{ here: number; of: number }[]>`
      select count(distinct a.child_id) filter (where a.status = 'present')::int as here, count(distinct a.child_id)::int as of
      from attendance a
      where a.on_date = ${on}::date and a.tenant_id = ${school()}
        and a.program <> all(coalesce((select array(select jsonb_array_elements_text(value)) from config where key = 'attendance.care_programs'), '{}'))`;
    return r && r.of > 0 ? r : null;
  } catch {
    return null;
  }
}

/** "P3" from a period number, or the lesson's start time when the period has none (a period table not loaded for that grade). */
export const periodWords = (n: number | undefined, startsAt: string) => (n ? `P${n}` : startsAt);
