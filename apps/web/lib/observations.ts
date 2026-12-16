// What adults see a child do (ADR 0240): a child's notes, read through the database's door, which keeps red notes' words to their writer
// and those who mind the class, and counts each note's pattern; and the school's areas and themes (config observation.areas).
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
export type Area = { code: string; words: string; pillar?: string; themes: Theme[] };

/** The words for each colour, the same everywhere a note is shown. Red is "needs an adult", never a label on a child. */
export const SIGNAL_WORDS: Record<Signal, string> = { green: "Strength", amber: "Watching", red: "Needs an adult" };
export const SIGNAL_TONE: Record<Signal, "ok" | "wait" | "act"> = { green: "ok", amber: "wait", red: "act" };
export const SOURCE_WORDS: Record<Observation["source"], string> = { typed: "Typed", voice: "Voice note", lesson: "Lesson note", ticket: "Parent ticket" };

export async function observationsOf(child: string): Promise<Observation[]> {
  return sql<Observation[]>`select * from public.observations_of(${child})`;
}

export async function observationAreas(): Promise<Area[]> {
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
