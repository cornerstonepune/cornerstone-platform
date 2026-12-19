// What adults see a child do (ADR 0240): a child's notes, read through the database's door, which keeps red notes' words to their writer
// and those who mind the class, and counts each note's pattern; and the school's areas and themes (config observation.areas).
import { unstable_cache } from "next/cache";
import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";

export type Signal = "green" | "amber" | "red";
export type Observation = {
  id: string;
  observed_on: Date;
  area: string;
  theme: string | null;
  signal: Signal;
  words: string | null;
  by_name: string | null;
  by_me: boolean;
  source: "typed" | "voice" | "lesson" | "ticket";
  follow_up: "open" | "closed" | null;
  follow_up_note: string | null;
  closed_by: string | null;
  may_change: boolean;
  may_close: boolean;
  same_n: number;
  same_days: number;
  pattern: boolean;
  corrected: boolean;
};
export type Theme = { code: string; words: string };
export type Area = {
  code: string;
  words: string;
  pillar?: string;
  themes: Theme[];
};

/** The words for each colour, the same everywhere a note is shown. Red is "needs an adult", never a label on a child. */
export const SIGNAL_WORDS: Record<Signal, string> = {
  green: "Strength",
  amber: "To support",
  red: "Needs an adult",
};
export const SIGNAL_TONE: Record<Signal, "ok" | "wait" | "act"> = {
  green: "ok",
  amber: "wait",
  red: "act",
};
export const SOURCE_WORDS: Record<Observation["source"], string> = {
  typed: "Typed",
  voice: "Voice note",
  lesson: "Lesson note",
  ticket: "Parent ticket",
};

export async function observationsOf(child: string): Promise<Observation[]> {
  return sql<Observation[]>`select * from public.observations_of(${child})`;
}

/** Seeded, kept 5 minutes across requests (19 Dec 2026: every child page asked; live database short of memory). */
export const observationAreas = unstable_cache(observationAreasNow, ["observation-areas"], { revalidate: 300 });

async function observationAreasNow(): Promise<Area[]> {
  const [row] = await sql<{ value: Area[] }[]>`select value from config where tenant_id = ${school()} and key = 'observation.areas'`;
  return Array.isArray(row?.value) ? row.value : [];
}

/** An area's and a theme's words from their codes (a code the school since dropped reads as itself). */
export function namer(areas: Area[]) {
  const area = new Map(areas.map((a) => [a.code, a]));
  return {
    area: (code: string) => area.get(code)?.words ?? code,
    theme: (a: string, t: string | null) => (t ? (area.get(a)?.themes.find((x) => x.code === t)?.words ?? t) : null),
  };
}

/** One thing the school has noticed about a child (ADR 0240, v2 after Nimish 16 Dec: lead with what the system makes of the notes, in a
 *  sentence, with its evidence and the next step; area and colour are small words). Counts come from the notes, never from a model. */
export type Finding = {
  key: string;
  kind: "red" | "support" | "strength" | "early";
  area: string;
  theme: string | null;
  notes: Observation[];
  days: number;
  adults: number;
  weeks: number;
};

/** Open red follow-ups first, then patterns to support, then strengths, then repeats not yet a pattern. A single green or amber note is
 *  not a finding: it stays in the table of every note. */
export function findingsOf(notes: Observation[]): Finding[] {
  const groups = new Map<string, Observation[]>();
  for (const n of notes) {
    const key = n.signal === "red" ? `red|${n.id}` : `${n.area}|${n.theme ?? ""}|${n.signal}`;
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  const DAY = 86_400_000;
  const found: Finding[] = [];
  for (const [key, g] of groups) {
    const first = g[0];
    const kind: Finding["kind"] | null =
      first.signal === "red"
        ? first.follow_up === "open"
          ? "red"
          : null
        : first.pattern
          ? first.signal === "amber"
            ? "support"
            : "strength"
          : g.length > 1
            ? "early"
            : null;
    if (!kind) continue;
    const times = g.map((n) => new Date(n.observed_on).getTime());
    found.push({
      key,
      kind,
      area: first.area,
      theme: first.theme,
      notes: g,
      days: new Set(times).size,
      adults: new Set(g.map((n) => n.by_name ?? "")).size,
      weeks: Math.max(1, Math.ceil((Math.max(...times) - Math.min(...times) + DAY) / (7 * DAY))),
    });
  }
  const order = { red: 0, support: 1, strength: 2, early: 3 };
  found.sort((a, b) => order[a.kind] - order[b.kind] || b.notes.length - a.notes.length);
  return found;
}
