// My day's days, and the words of its work (CP-69; ADR 0339). Pure: the day switcher's days, the week that "Done this week" covers, and what each kind of work is
// called and drawn as. The list itself is app/(app)/my-day/needs.ts. Nothing is read here, nothing ranks a person.
import type { Kind as Tile } from "@/components/kind-tile";
import type { ActionKind } from "@/components/ui/action";
import type { Finished } from "./my-day-done";
import { TODO_GROUPS, type Kind } from "./todo";

const DAY_MS = 86_400_000;
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** A day in words, day before month: "Mon 23-Nov". */
export function dateWords(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return `${d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ${d.getUTCDate()}-${d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }).replace("Sept", "Sep")}`;
}

/** School days from `from`, counted, up to `to`, not counted. */
export type Window = { from: string; to: string };
/** The week a day is in, Monday to Sunday. */
export function weekOf(day: string): Window {
  const monday = addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
  return { from: monday, to: addDays(monday, 7) };
}

export const TILE: Record<Kind, Tile> = { check: "assessment", signoff: "assessment", classpaper: "assessment", home: "assessment", generate: "assessment", empty: "assessment", report: "note", skill: "skill", ask: "skill", taught: "objective", note: "note", record: "note" };
/** The school job each kind of work's next step does (ADR 0213, P2); a kind with none keeps a plain button. */
export const JOB: Partial<Record<Kind, ActionKind>> = { check: "check", signoff: "sign", classpaper: "sign", home: "sign", report: "sign", taught: "sign", note: "sign", skill: "sign", generate: "make", record: "make", empty: "upload" };
export const DONE_WORDS: Record<Finished["kind"], string> = {
  check: "Answers checked",
  signoff: "Papers signed off",
  classpaper: "Class papers approved",
  home: "Home assessments approved",
  report: "Parent reports approved",
  ask: "Questions answered",
  empty: "Scans read again",
  taught: "Topics marked as taught",
  generate: "Assessments made",
  note: "Notes confirmed",
  record: "Notes recorded",
  skill: "Skills approved",
  clash: "Clashes settled",
  draft: "Timetable drafts approved",
};
const DONE_HOME: Partial<Record<Finished["kind"], string>> = { clash: "/timetable/fortnight", draft: "/timetable/fortnight" };
/** The page that does a kind of work. */
export const doneHome = (k: Finished["kind"]) => DONE_HOME[k] ?? TODO_GROUPS.find((g) => g.kinds.includes(k as Kind))?.home ?? "/my-day";
