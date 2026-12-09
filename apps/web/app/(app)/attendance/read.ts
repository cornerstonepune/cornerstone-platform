// What the Attendance page's Overview and Children tabs read (ADR 0190): the engine's numbers (`POST /attendance/overview`, code computes
// every one; a child is only an id), the names of the children a page draws (through `pii.read_child`, which logs who asked), and the
// words the page says them in. Nothing here writes.
import { EngineDown, engineSend } from "@/lib/engine";
import { sql } from "@/lib/db";
import { grades } from "@/lib/queries";

export type ClassRow = {
  class_id: string;
  grade: string;
  section: string;
  pct: number | null;
  present: number;
  absent: number;
  leave: number;
  weeks: { week: string; pct: number | null }[];
  months: Record<string, number | null>;
  today: { taken: boolean; here: number; away: number; late: number };
};
export type ChildRow = { child_id: string; class_id: string; present: number; absent: number; leave: number; late: number; unmarked: number; pct: number | null; last_away: string | null };
export type Reason = "under" | "away_running" | "same_weekday" | "late_often";
export type Watch = { child_id: string; class_id: string; reason: Reason; detail: string };
export type Overview = {
  start: string;
  end: string;
  today: string;
  school_pct: number | null;
  watch_pct: number;
  classes: ClassRow[];
  children: ChildRow[];
  watch: Watch[];
  weekdays: { weekday: number; name: string; pct: number | null }[];
};

/** The engine's numbers for the classes the person may see between two days (every class for a coordinator). `null` when this person may not see that class. */
export async function readOverview(email: string, start: string, end: string, classId: string | null, classIds: string[] | null = null): Promise<Overview | null> {
  const res = await engineSend("/attendance/overview", { actor: email, start, end, class_id: classId, class_ids: classIds });
  if (res.status === 403) return null;
  if (!res.ok) throw new EngineDown(`The engine refused that (${res.status}). Nothing was changed.`);
  return (await res.json()) as Overview;
}

/** A percent as the page says it: whole when it is whole ("80%"), else one place ("66.7%"); a dash when there is nothing to divide. */
export const say = (p: number | null | undefined) => (p === null || p === undefined ? "—" : Number.isInteger(p) ? `${p}%` : `${p.toFixed(1)}%`);

/** The names of the children a page draws, by `pii.read_child` (logged). Only the ids given are read. */
export async function childNames(email: string, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const uniq = [...new Set(ids)];
  if (!uniq.length) return out;
  const rows = await sql<{ id: string; first_name: string; last_name: string | null }[]>`
    select c.id::text, p.first_name, p.last_name from unnest(${uniq}::uuid[]) c(id) cross join lateral pii.read_child(c.id, ${email}) p`;
  for (const r of rows) out.set(r.id, `${r.first_name}${r.last_name ? ` ${r.last_name}` : ""}`);
  return out;
}

/** The class names ("Grade 2 A") by class id, from the grade's name and the section. */
export async function classNames(rows: readonly { class_id: string; grade: string; section: string }[]): Promise<Map<string, string>> {
  const g = await grades();
  return new Map(rows.map((r) => [r.class_id, `${g.name(r.grade)} ${r.section}`]));
}

const DAYS = (n: string) => `Away most ${n}s`;
/** Why a child is listed under Children to watch, in words. */
export const WHY: Record<Reason, (detail: string, watchPct: number) => string> = {
  under: (_d, pct) => `Under ${pct}% this term`,
  away_running: (d) => `Away ${d} running`,
  same_weekday: (d) => DAYS(d),
  late_often: (d) => `Late ${d}`,
};
