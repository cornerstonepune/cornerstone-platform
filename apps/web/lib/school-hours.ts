import { sql } from "./db";

// The school's hours in words (ADR 0265 item 5): the setting the ticket clock counts in (config `tickets.school_hours`, read by
// packages/engine/engine/desk/clock.py), said to staff on Parent questions and to a parent on their Messages page, so "quiet
// hours" are the same hours the deadlines run in. The default is the engine clock's own DEFAULT_HOURS.
type Hours = { start: string; end: string; weekdays: number[] };
const DEFAULT: Hours = { start: "08:00", end: "18:00", weekdays: [1, 2, 3, 4, 5] };
const DAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** "8 am", "6:30 pm" from "HH:MM". */
export function clockWords(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const hour = ((h + 11) % 12) + 1;
  return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/** "Monday to Friday, 8 am to 6 pm"; days that do not run on read as a list ("Monday, Wednesday and Friday"). Pure. */
export function hoursWords(raw: Partial<Hours> | null | undefined): string {
  const h = { ...DEFAULT, ...(raw ?? {}) };
  const days = [...new Set(h.weekdays.map(Number))].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  const run = days.length > 1 && days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  const dayWords = !days.length ? "school days" : days.length === 1 ? DAYS[days[0]] : run ? `${DAYS[days[0]]} to ${DAYS[days[days.length - 1]]}` : `${days.slice(0, -1).map((d) => DAYS[d]).join(", ")} and ${DAYS[days[days.length - 1]]}`;
  return `${dayWords}, ${clockWords(h.start)} to ${clockWords(h.end)}`;
}

/** The school's hours in words, read from config. */
export async function schoolHoursWords(): Promise<string> {
  const [row] = await sql<{ v: Partial<Hours> | null }[]>`select value as v from config where key = 'tickets.school_hours'`;
  return hoursWords(row?.v);
}
