// The educators' parent tickets (SO-class-desk, ADR 0150 items 2-5): who may see which chats, worked out here as every page
// works out who may see what, and the shapes the engine's `/desk/chats…` routes answer with. The tickets live in Chatwoot and
// are read and written only through the engine (lib/engine.ts); nothing here holds a parent's phone (ADR 0147 item 15).
import { sql } from "@/lib/db";
import { grades } from "@/lib/queries";
import { school, today } from "@/lib/queries-coordinator";

/** A row of the queue, as `GET /desk/chats` gives it (engine/desk/inbox.py `queue`). `child`: the children's first names
 *  ("Arjun", "Ishaan and Tara"), or null/absent until the engine names them (#1120). `since`: epoch seconds. */
export type DeskRow = {
  id: number;
  labels: string[];
  topic: string | null;
  who: string;
  child?: string | null;
  last: string;
  last_from: "parent" | "school" | "note";
  since: number | null;
  state: "waiting" | "answered";
};
/** One ticket, as `GET /desk/chats/{id}` gives it (inbox.py `ticket`): its messages oldest first, `at` in epoch seconds. */
export type DeskTicket = Omit<DeskRow, "last" | "last_from" | "since"> & {
  can_reply: boolean;
  messages: { at: number; kind: "parent" | "school" | "note"; who: string; text: string }[];
};
/** A class as the desk names it: its id, its Chatwoot label (`classLabel`) and its words ("K2 F": the grade's name from
 *  `grades()` in lib/queries.ts, a space, the section). */
export type DeskClass = { id: string; label: string; name: string };
/** Who the signed-in member of staff is on the desk: `every` (a desk reader: the coordinator or the head) or the classes
 *  they teach today. For `every`, `classes` is every class of the school this year (the "Put in class" choices); otherwise
 *  only theirs, in the order of their words. */
export type Desk = { every: boolean; classes: DeskClass[] };

/** A class's Chatwoot label, exactly as the engine's router writes it (engine/desk/router.py `class_label`):
 *  "class-" + grade + "-" + section, each part lower-cased, every run of characters other than a-z and 0-9 turned into
 *  one "-", and "-" trimmed from both ends of each part. ("K2", "F") → "class-k2-f"; ("Grade 3", " B ") → "class-grade-3-b". */
export function classLabel(grade: string, section: string): string {
  const part = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `class-${part(grade)}-${part(section)}`;
}

/** The signed-in member of staff's desk, from `pii.my_ticket_classes()` (one row: all_classes, class_ids) and
 *  `school_class` (id, grade_code, section, academic_year_id) read through `sql` (it carries who is asking). Never a
 *  phone, never a name of a child. */
export async function myDesk(): Promise<Desk> {
  const [mine] = await sql<{ all_classes: boolean; class_ids: string[] }[]>`select all_classes, class_ids from pii.my_ticket_classes()`;
  const every = mine?.all_classes ?? false;
  const ids = new Set(mine?.class_ids ?? []);
  if (!every && !ids.size) return { every, classes: [] };
  const rows = await sql<{ id: string; grade_code: string; section: string; current: boolean }[]>`
    select sc.id::text, sc.grade_code, sc.section, (${today()} between y.starts_on and y.ends_on) as current
    from school_class sc join academic_year y on y.id = sc.academic_year_id
    where sc.tenant_id = ${school()}`;
  const g = await grades();
  const classes = rows
    .filter((r) => (every ? r.current : ids.has(r.id)))
    .map((r) => ({ id: r.id, label: classLabel(r.grade_code, r.section), name: `${g.name(r.grade_code)} ${r.section}` }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { every, classes };
}
