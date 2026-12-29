import { DAY_MONTH, dashed } from "@/lib/week";
import type { CueName } from "@/components/cue";

// Finance setup's words (ADR 0281): each switch and each business as a founder says it. The codes are the database's.
export const ITEMS = {
  pf: { name: "Provident fund (PF)", what: "Kept from pay and matched by the school", number: "PF establishment code", cue: "pf" },
  esi: { name: "State insurance (ESI)", what: "Medical cover for lower-paid staff", number: "ESI employer code", cue: "esi" },
  pt: { name: "Professional tax (PT)", what: "Maharashtra's monthly tax, kept from pay", number: "PT registration number (PTRC)", cue: "pt" },
  lwf: { name: "Labour welfare fund (LWF)", what: "A small sum every June and December", number: "LWF establishment code", cue: "lwf" },
  tds: { name: "Tax deducted (TDS)", what: "Kept from salaries, rent and some bills", number: "TAN", cue: "tds" },
  gst: { name: "GST", what: "Taken from inside taxable fees; parents pay the same", number: "GSTIN", cue: "gst" },
} as const satisfies Record<string, { name: string; what: string; number: string; cue: CueName }>;
export type Item = keyof typeof ITEMS;

export const BUSINESSES = {
  school: { name: "School", what: "Tuition, admission and yearly fees", cue: "school" },
  daycare: { name: "Daycare", what: "Monthly daycare and after-school care", cue: "daycare" },
  clubs: { name: "Clubs", what: "Paid clubs and activities", cue: "clubs" },
  transport: { name: "Transport", what: "Bus routes", cue: "transport" },
  shared: { name: "Shared", what: "Costs of more than one business", cue: "shared" },
} as const satisfies Record<string, { name: string; what: string; cue: CueName }>;
export type Business = keyof typeof BUSINESSES;

/** How a cost marked Shared is split between the businesses (ADR 0307). */
export const BASES = {
  space: { name: "Rent and running the campuses", by: "By space", what: "Rent, utilities, housekeeping, repairs", cue: "shared" },
  hours: { name: "People who work for more than one", by: "By hours", what: "Salaries marked Shared", cue: "shared" },
} as const satisfies Record<string, { name: string; by: string; what: string; cue: CueName }>;
export type Basis = keyof typeof BASES;
/** The businesses a shared cost can fall to: every one but Shared itself. */
export const EARNERS = ["school", "daycare", "clubs", "transport"] as const satisfies readonly Business[];

/** The kind of work a salary is for (ADR 0306): where it comes off in the profit and loss. */
export const WORK = {
  teaching: "Teaching (teachers and assistants)",
  campus: "Running a campus (principal, coordinators, didis)",
  central: "The office (accounts, admissions, founders)",
} as const;
export type Work = keyof typeof WORK;

/** "2027-04" → "Apr 2027". */
export const MONTH = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }).replace("Sept", "Sep");
/** The month and those after it, `n` in all, as "YYYY-MM". */
export const monthsFrom = (m: string, n: number) => Array.from({ length: n }, (_, i) => shiftMonth(m, i));
/** The month `by` away from `m`, "YYYY-MM". */
export const shiftMonth = (m: string, by: number) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + by, 1)).toISOString().slice(0, 7);
/** A month from the address, "YYYY-MM", or null when it is not one. */
export const aMonth = (m: string | undefined) => (m && /^20\d{2}-(0[1-9]|1[0-2])$/.test(m) ? m : null);
/** The first month of the accounting year (April to March) that holds `m`. */
export const yearOf = (m: string) => `${Number(m.slice(0, 4)) - (Number(m.slice(5)) < 4 ? 1 : 0)}-04`;
/** "2027-04-05" → "5 Apr 2027". */
export const DAY = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).replace(DAY_MONTH, dashed);
/** The first month of the quarter that holds `m`; the first quarter starts in April. */
export const quarterOf = (m: string) => shiftMonth(m, -((Number(m.slice(5)) + 8) % 3));
/** The first and last month of the span that holds `m`: the month itself, its quarter, or its accounting year. */
export const monthsOf = (m: string, span?: string): [string, string] => (span === "year" ? [yearOf(m), shiftMonth(yearOf(m), 11)] : span === "quarter" ? [quarterOf(m), shiftMonth(quarterOf(m), 2)] : [m, m]);
