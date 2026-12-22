import type { CueName } from "@/components/cue";

// Finance setup's words (ADR 0281): each switch and each business as a founder says it. The codes are the database's.
export const ITEMS = {
  pf: { name: "Provident fund (PF)", what: "Kept from pay and matched by the school", number: "PF establishment code", cue: "pf" },
  esi: { name: "State insurance (ESI)", what: "Medical cover for lower-paid staff", number: "ESI employer code", cue: "esi" },
  pt: { name: "Professional tax (PT)", what: "Maharashtra's monthly tax, kept from pay", number: "PT registration number (PTRC)", cue: "pt" },
  lwf: { name: "Labour welfare fund (LWF)", what: "A small sum every June and December", number: "LWF establishment code", cue: "lwf" },
  tds: { name: "Tax deducted (TDS)", what: "Kept from salaries, rent and some bills", number: "TAN", cue: "tds" },
  gst: { name: "GST", what: "Added to what is taxable, on a tax invoice", number: "GSTIN", cue: "gst" },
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

/** "2027-04" → "Apr 2027". */
export const MONTH = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }).replace("Sept", "Sep");
/** The month and those after it, `n` in all, as "YYYY-MM". */
export const monthsFrom = (m: string, n: number) => Array.from({ length: n }, (_, i) => shiftMonth(m, i));
/** The month `by` away from `m`, "YYYY-MM". */
export const shiftMonth = (m: string, by: number) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + by, 1)).toISOString().slice(0, 7);
