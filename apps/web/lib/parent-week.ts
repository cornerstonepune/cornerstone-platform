import type { DayMark, WeekLesson } from "@/app/parent/data";

// The date and time words of the parent's Timetable, Progress and Home (ADR 0192). Plain dates "YYYY-MM-DD" throughout; the school's day is Indian time.

const DAY = 864e5;
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** The school's today, "YYYY-MM-DD" (Indian time, as every parent page reads it). */
export const schoolToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
export const addDays = (d: string, n: number) => new Date(utc(d) + n * DAY).toISOString().slice(0, 10);
/** 1 Monday … 7 Sunday. */
export const isoDay = (d: string) => new Date(utc(d)).getUTCDay() || 7;
export const weekdayName = (d: string, style: "short" | "long" = "short") => new Date(utc(d)).toLocaleDateString("en-GB", { weekday: style, timeZone: "UTC" });
export const dayWords = (d: string) => new Date(utc(d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const monthName = (d: string) => new Date(utc(d)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
/** The Monday of the week that holds `d`; a Saturday or Sunday belongs to the week that comes. */
export const schoolWeekOf = (d: string) => (isoDay(d) > 5 ? addDays(d, 8 - isoDay(d)) : addDays(d, 1 - isoDay(d)));

/** A time as the drawing says it: 13:00 is "1:00". */
export const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}`;
};

/** The day to open on: the asked day when it has lessons, else today, else the next school day with lessons, else the first. */
export function dayToShow(lessons: readonly WeekLesson[], today: string, asked?: string): string | null {
  const dates = [...new Set(lessons.map((l) => l.on_date))].sort();
  if (asked && dates.includes(asked)) return asked;
  return dates.find((d) => d >= today) ?? dates[0] ?? null;
}

/** A year of the school's marks in four numbers: days in (here or late), of the days marked, late and away. Never a score. */
export function tally(days: readonly DayMark[]) {
  const late = days.filter((d) => d.mark === "late").length;
  const away = days.filter((d) => d.mark === "away").length;
  return { marked: days.length, in: days.length - away, late, away, percent: days.length ? Math.round(((days.length - away) / days.length) * 100) : null };
}

/** The first day of the school's year that holds `today` (1 April). */
export const yearStart = (today: string) => `${Number(today.slice(5, 7)) >= 4 ? today.slice(0, 4) : Number(today.slice(0, 4)) - 1}-04-01`;
