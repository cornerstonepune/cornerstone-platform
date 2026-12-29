import { MONTH, monthsOf, shiftMonth } from "./words";

// The months a money page counts, and the ones they are set beside (ADR 0322). Pure, so a test reads it.
export type Span = "month" | "quarter" | "year";
export type Period = {
  month: string; span: Span; from: string; to: string;
  /** The period is still running: it is counted up to this month, never into months that have fees and no costs yet. */
  soFar: boolean;
  /** As many months of the period before it, from its start, so three months are never set beside two. */
  was: [string, string];
};
const MONTHS = { month: 1, quarter: 3, year: 12 } as const;

export const spanOf = (s: string | undefined): Span => (s === "quarter" || s === "year" ? s : "month");
/** The first to the last, both counted, "YYYY-MM". */
export const monthsBetween = (from: string, to: string): string[] => (from > to ? [] : [from, ...monthsBetween(shiftMonth(from, 1), to)]);

/** The period that holds `month`, seen from the month it is `now`. */
export function periodOf(month: string, span: Span, now: string): Period {
  const [from, end] = monthsOf(month, span);
  const soFar = from <= now && now < end;
  const to = soFar ? now : end;
  const before = shiftMonth(from, -MONTHS[span]);
  return { month, span, from, to, soFar, was: [before, shiftMonth(before, monthsBetween(from, to).length - 1)] };
}

/** "Dec 2026", "Oct to Dec 2026", "Apr 2026 to Mar 2027". */
export const sayMonths = (from: string, to: string) => (from === to ? MONTH(from) : from.slice(0, 4) === to.slice(0, 4) ? `${MONTH(from).slice(0, 3)} to ${MONTH(to)}` : `${MONTH(from)} to ${MONTH(to)}`);

/** The five periods asked for most (Nimish, 29 Dec 2026: "the P&L for the last month, last quarter"), as a month and a span. */
export const QUICK = (now: string): { label: string; month: string; span: Span }[] => [
  { label: "This month", month: now, span: "month" },
  { label: "Last month", month: shiftMonth(now, -1), span: "month" },
  { label: "This quarter", month: now, span: "quarter" },
  { label: "Last quarter", month: shiftMonth(now, -3), span: "quarter" },
  { label: "This year", month: now, span: "year" },
];
