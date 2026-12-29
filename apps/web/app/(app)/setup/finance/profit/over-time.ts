import { monthsBetween, sayMonths, type Period } from "../period";
import { MONTH, yearOf } from "../words";
import { levels, type Line, type Month, type Row } from "./levels";

// A period of the profit and loss beside the one before it, and each line's months since April (ADR 0322). Pure: the page reads, this adds up.
export type Timed = Pick<Row, "id" | "what" | "under" | "head" | "total"> & {
  cost: boolean; now: number; was: number; trend: number[];
  /** A salaries line in a period with no month's pay closed: nobody knows it yet, which is not nothing. */ unknown?: { now: boolean; was: boolean };
};
export type OverTime = {
  rows: Timed[]; kept: Timed[]; lines: Line[]; out: Timed;
  /** Whether any cost is entered in the period, and in the one before: without one there is no profit to say, only income. */
  known: { now: boolean; was: boolean };
  /** Whether every month of each has its pay closed. A step after costs is set beside the period before, or given as a part of the income, only then: a missing
   *  month of salaries is not a better one. */
  paid: { now: boolean; was: boolean };
  /** The months of the period with no pay closed, and with no bill entered. */
  missing: { pay: string[]; bills: string[] };
};
/** The first month to read for a period: April of its year, or the start of the one before it. */
export const readFrom = (p: Period) => [yearOf(p.from), p.was[0]].sort()[0];

const PAY = ["Salaries", "Employer's share of PF, ESI and LWF"];
const isCost = (l: Line) => l.side === "cost" && l.level !== "asset" && l.level !== "advance";
const isBill = (l: Line) => l.side === "cost" && !PAY.includes(l.what) && !l.what.startsWith("Claims: ") && !["depreciation", "tax"].includes(l.level);

export function overTime(months: Month[], p: Period): OverTime {
  const inside = (m: string, [a, b]: [string, string]) => m >= a && m <= b;
  const at = (span: [string, string]) => months.filter((m) => inside(m.month, span));
  const all = levels(months.flatMap((m) => m.lines).sort((a, b) => a.ord - b.ord));
  const each = new Map(months.map((m) => { const l = levels(m.lines); return [m.month, new Map([...l.rows, ...l.kept].map((r) => [r.id, r.by.all ?? 0]))]; }));
  const sum = (id: string, span: [string, string]) => Math.round(at(span).reduce((t, m) => t + (each.get(m.month)!.get(id) ?? 0), 0) * 100) / 100;
  const since = monthsBetween(yearOf(p.from), p.to);
  const paid = (l: Line) => l.what === "Salaries";
  const staff = new Set(months.flatMap((m) => m.lines.filter(paid).map((l) => l.head)));
  const closed = (span: [string, string]) => at(span).some((m) => m.lines.some(paid));
  const unknown = { now: !closed([p.from, p.to]), was: !closed(p.was) };
  const trend = (r: Row) => since.filter((m) => !r.head || !staff.has(r.head) || closed([m, m])).map((m) => each.get(m)?.get(r.id) ?? 0);
  const timed = (r: Row): Timed => ({
    id: r.id, what: r.what, under: r.under, head: r.head, total: r.total, cost: r.id.startsWith("-1:"), now: sum(r.id, [p.from, p.to]), was: sum(r.id, p.was), trend: trend(r),
    unknown: r.head && staff.has(r.head) ? unknown : undefined,
  });
  const rows = all.rows.map(timed);
  const costs = rows.filter((r) => r.cost);
  const add = (k: "now" | "was") => Math.round(costs.reduce((t, r) => t + r[k], 0) * 100) / 100;
  const none = (has: (l: Line) => boolean) => at([p.from, p.to]).filter((m) => !m.lines.some(has)).map((m) => m.month);
  return {
    rows, kept: all.kept.map(timed), lines: at([p.from, p.to]).flatMap((m) => m.lines),
    out: { id: "out", what: "All money out", total: true, cost: true, now: add("now"), was: add("was"), trend: since.map((m) => costs.reduce((t, r) => t + (each.get(m)?.get(r.id) ?? 0), 0)) },
    known: { now: at([p.from, p.to]).some((m) => m.lines.some(isCost)), was: at(p.was).some((m) => m.lines.some(isCost)) },
    paid: { now: monthsBetween(p.from, p.to).every((m) => closed([m, m])), was: monthsBetween(...p.was).every((m) => closed([m, m])) },
    missing: { pay: none(paid), bills: none(isBill) },
  };
}

/** "Nov 2026", "Oct to Dec 2026", "Apr, Jun and Dec 2026": months as a person says them. */
export function sayList(ms: string[]): string {
  if (ms.length > 1 && monthsBetween(ms[0], ms[ms.length - 1]).length === ms.length) return sayMonths(ms[0], ms[ms.length - 1]);
  const words = ms.map((m, i) => (ms[i + 1]?.slice(0, 4) === m.slice(0, 4) ? MONTH(m).slice(0, 3) : MONTH(m)));
  return words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}
/** "2.7% more", "3% less", "the same": how far a figure moved against the one before; nothing where a percentage would say nothing (from a loss, or tenfold). */
export const moved = (now: number, was: number) => {
  if (was <= 0 || now > was * 10) return "";
  const pct = Math.round(((now - was) / was) * 1000) / 10;
  return pct === 0 ? "the same" : `${Math.abs(pct)}% ${pct > 0 ? "more" : "less"}`;
};
