// Today (UI-7): the rules that turn what the engine says into what the screen shows. Pure, so a test can read them.
// Nothing here ranks or scores a person: every figure is a whole count of rows (docs/frontend/SPEC.md, Today).

/** Where a lesson stands in the day, the three words Today's timeline says (page charter B1): taught, running now, or the next to come. */
export type Mark = "done" | "now" | "next";

/** "Wednesday 18-Nov": the eyebrow's day. */
export function dayWords(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const wd = d.toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  const mon = d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }).replace("Sept", "Sep");
  return `${wd} ${String(d.getUTCDate()).padStart(2, "0")}-${mon}`;
}

/** "Fortnight 9, week A" (or "" when the day is on no fortnight). */
export const fortnightWords = (f: { number: number } | null, week: "A" | "B" | null) => (f ? `Fortnight ${f.number}${week ? `, week ${week}` : ""}` : "");

/** A count in words: "1 note", "3 notes". */
export const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
