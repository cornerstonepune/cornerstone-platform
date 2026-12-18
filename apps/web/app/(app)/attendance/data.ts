// SO-register (ADR 0166): what /children/register reads. A day's register is `pii.register_day` (the marks, and whether a
// parent's absence notice covers the day); a child's name is read only through `pii.read_child`, which logs who asked, and
// only for the children the page draws. A parent's first name and phone are `pii.parent` (never logged, never printed).
import { sql } from "@/lib/db";
import { grades, staffList } from "@/lib/queries";
import { school } from "@/lib/queries-coordinator";

const STAFF = "a member of staff";
export type Mark = "here" | "away" | "late";
export type Kid = { id: string; classId: string; name: string; mark: Mark | null; by: string | null; byId: string | null; at: string | null; told: boolean; words: string | null };
export type ClassDay = { id: string; name: string; kids: Kid[]; takenAt: string | null; takenBy: string | null; takenById: string | null };
export type Register = { taken: boolean; takenAt: string | null; here: number; away: number; late: number; notTold: number };
export type Silent = { kid: Kid; className: string; by: string; parent: string | null; phone: string | null };

/** True for a real calendar day written YYYY-MM-DD (2026-02-30 is not): a round trip through Date, in UTC. */
export const realDate = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** An Indian mobile as wa.me digits (91 + 10), or null when it is not one: 10 digits, or 12 starting 91, spaces, + and - ignored. */
export const waDigits = (phone: string) => {
  const d = phone.replace(/[\s+-]/g, "");
  return /^[6-9]\d{9}$/.test(d) ? `91${d}` : /^91[6-9]\d{9}$/.test(d) ? d : null;
};

/** The day's register of `classes` (null: every class), with every child's name read only for `named` classes and for the children away and not told. */
export async function registerDay(on: string, classes: string[] | null, named: Set<string> | null, email: string, zone: string) {
  const rows = await sql<{ class_id: string; child_id: string; mark: Mark | null; marked_by: string | null; marked_at: Date | null; told: boolean; told_words: string | null; roll_no: string }[]>`
    select r.class_id::text, r.child_id::text, r.mark, r.marked_by, r.marked_at, r.told, r.told_words, e.roll_no
    from pii.register_day(${school()}, ${on}::date, ${classes as string[] | null}::uuid[], ${email}) r
    join enrolment e on e.class_id = r.class_id and e.child_id = r.child_id and e.from_date <= ${on}::date and (e.to_date is null or e.to_date >= ${on}::date)
    order by roll_order(e.roll_no), e.roll_no`;
  const silent = (r: (typeof rows)[number]) => r.mark === "away" && !r.told;
  const seen = rows.filter((r) => (named ? named.has(r.class_id) : false) || silent(r)).map((r) => r.child_id);
  const first = new Map<string, string>();
  if (seen.length) {
    const names = await sql<{ id: string; first_name: string; last_name: string | null }[]>`
      select c.id::text, p.first_name, p.last_name from unnest(${seen}::uuid[]) c(id) cross join lateral pii.read_child(c.id, ${email}) p`;
    for (const n of names) first.set(n.id, `${n.first_name}${n.last_name ? ` ${n.last_name}` : ""}`);
  }
  const g = await grades();
  const ids = [...new Set(rows.map((r) => r.class_id))];
  const cls = ids.length ? await sql<{ id: string; grade_code: string; section: string }[]>`select id::text, grade_code, section from school_class where id = any(${ids}::uuid[])` : [];
  const people = await staffList();
  const staff = new Map(people.map((s) => [s.email, s.name]));
  const staffId = new Map(people.map((s) => [s.email, s.id ?? null]));
  const hhmm = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false });
  const days: ClassDay[] = cls
    .sort((a, b) => g.ord(a.grade_code) - g.ord(b.grade_code) || a.section.localeCompare(b.section, "en", { numeric: true }))
    .map((c) => ({ id: c.id, name: `${g.name(c.grade_code)} ${c.section}`, kids: [] as Kid[], takenAt: null as string | null, takenBy: null as string | null, takenById: null as string | null }));
  for (const r of rows) {
    const day = days.find((d) => d.id === r.class_id)!;
    day.kids.push({ id: r.child_id, classId: r.class_id, name: first.get(r.child_id) ?? "", mark: r.mark, by: (r.marked_by && staff.get(r.marked_by)) || STAFF, byId: staffId.get(r.marked_by ?? "") ?? null, at: r.marked_at ? hhmm(r.marked_at) : null, told: r.told, words: r.told_words });
    if (r.marked_at && (!day.takenAt || hhmm(r.marked_at) < day.takenAt)) {
      day.takenAt = hhmm(r.marked_at);
      day.takenBy = staff.get(r.marked_by ?? "") ?? STAFF;
      day.takenById = staffId.get(r.marked_by ?? "") ?? null;
    }
  }
  return days;
}

/** For each child away and not told: the first parent of the family with a usable mobile (mother first, then the rest by when they were added), as a first name and wa.me digits. */
export async function firstParents(childIds: string[]): Promise<Map<string, { first: string; phone: string }>> {
  const out = new Map<string, { first: string; phone: string }>();
  if (!childIds.length) return out;
  const rows = await sql<{ child_id: string; first_name: string; phone: string | null }[]>`
    select fc.child_id::text, pp.first_name, pp.phone
    from family_child fc join parent p on p.family_id = fc.family_id join pii.parent pp on pp.parent_id = p.id
    where fc.child_id = any(${childIds}::uuid[])
    order by fc.child_id, (p.relation = 'Mother') desc, p.created_at, p.id`;
  for (const r of rows) {
    const phone = waDigits(r.phone ?? "");
    if (phone && !out.has(r.child_id)) out.set(r.child_id, { first: r.first_name, phone });
  }
  return out;
}

/** What each class's register says on `on`, as counts only and with no name read: how many are here, away, late, how many away with no word from a parent, and when the first mark was made. */
export async function registerCounts(on: string, classIds: string[] | null, email: string, zone: string) {
  const rows = await sql<{ class_id: string; mark: Mark | null; told: boolean; marked_at: Date | null }[]>`
    select r.class_id::text, r.mark, r.told, r.marked_at from pii.register_day(${school()}, ${on}::date, ${classIds as string[] | null}::uuid[], ${email}) r`;
  const hhmm = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false });
  const out = new Map<string, Register>();
  for (const r of rows) {
    const c = out.get(r.class_id) ?? { taken: false, takenAt: null, here: 0, away: 0, late: 0, notTold: 0 };
    if (r.mark) {
      c.taken = true;
      c[r.mark] += 1;
      if (r.mark === "away" && !r.told) c.notTold += 1;
    }
    if (r.marked_at && (!c.takenAt || hhmm(r.marked_at) < c.takenAt)) c.takenAt = hhmm(r.marked_at);
    out.set(r.class_id, c);
  }
  return out;
}

/** What the school's own attendance file (the gate) says on `on`, as counts only and no name: per class, how many children are in (present) and how many absent or on leave. Care programmes are left out; a child counts once. */
export async function gateCounts(on: string, classIds: string[] | null) {
  const rows = await sql<{ class_id: string; in: number; absent: number }[]>`
    select e.class_id::text,
           count(distinct a.child_id) filter (where a.status = 'present')::int as "in",
           count(distinct a.child_id) filter (where a.status in ('absent', 'leave'))::int as absent
    from attendance a
    join enrolment e on e.child_id = a.child_id and e.from_date <= ${on}::date and (e.to_date is null or e.to_date >= ${on}::date)
    where a.on_date = ${on}::date and a.tenant_id = ${school()}
      and a.program <> all(coalesce((select array(select jsonb_array_elements_text(value)) from config where key = 'attendance.care_programs'), '{}'))
      and (${classIds as string[] | null}::uuid[] is null or e.class_id = any(${classIds as string[] | null}::uuid[]))
    group by e.class_id`;
  return new Map(rows.map((r) => [r.class_id, { in: r.in, absent: r.absent }]));
}
