// SO-register (ADR 0166): what /children/register reads. A day's register is `pii.register_day` (the marks, and whether a
// parent's absence notice covers the day); a child's name is read only through `pii.read_child`, which logs who asked, and
// only for the children the page draws. A parent's first name and phone are `pii.parent` (never logged, never printed).
import { sql } from "@/lib/db";
import { grades, staffList } from "@/lib/queries";
import { school } from "@/lib/queries-coordinator";

export type Mark = "here" | "away" | "late";
export type Kid = { id: string; classId: string; name: string; mark: Mark | null; by: string | null; at: string | null; told: boolean; words: string | null };
export type ClassDay = { id: string; name: string; kids: Kid[]; takenAt: string | null; takenBy: string | null };
export type Silent = { kid: Kid; className: string; by: string; parent: string | null; phone: string | null };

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
  const staff = new Map((await staffList()).map((s) => [s.email, s.name]));
  const hhmm = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false });
  const days: ClassDay[] = cls
    .map((c) => ({ id: c.id, name: `${g.name(c.grade_code)} ${c.section}`, kids: [] as Kid[], takenAt: null as string | null, takenBy: null as string | null }))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const r of rows) {
    const day = days.find((d) => d.id === r.class_id)!;
    day.kids.push({ id: r.child_id, classId: r.class_id, name: first.get(r.child_id) ?? "", mark: r.mark, by: (r.marked_by && staff.get(r.marked_by)) || r.marked_by, at: r.marked_at ? hhmm(r.marked_at) : null, told: r.told, words: r.told_words });
    if (r.marked_at && (!day.takenAt || hhmm(r.marked_at) < day.takenAt)) {
      day.takenAt = hhmm(r.marked_at);
      day.takenBy = staff.get(r.marked_by ?? "") ?? r.marked_by;
    }
  }
  return days;
}

/** For each child away and not told: the first parent of the family with a phone (mother first), as a first name and digits. */
export async function firstParents(childIds: string[]): Promise<Map<string, { first: string; phone: string }>> {
  if (!childIds.length) return new Map();
  const rows = await sql<{ child_id: string; first_name: string; phone: string }[]>`
    select distinct on (fc.child_id) fc.child_id::text, pp.first_name, pp.phone
    from family_child fc join parent p on p.family_id = fc.family_id join pii.parent pp on pp.parent_id = p.id
    where fc.child_id = any(${childIds}::uuid[]) and coalesce(pp.phone, '') <> ''
    order by fc.child_id, p.created_at, p.id`;
  return new Map(rows.map((r) => [r.child_id, { first: r.first_name, phone: r.phone }]));
}
