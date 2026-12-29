import { sql } from "@/lib/db";
import type { Business } from "../words";

// The profit and loss as rows (ADR 0306), for the page and its Excel file.
export type Level = "income" | "children" | "teaching" | "campus" | "central" | "depreciation" | "interest" | "tax" | "asset" | "advance";
export type Line = { side: "income" | "cost"; what: string; head: string; level: Level; ord: number; business: Business; amount: number; unsaid: number };
export type Row = { id: string; what: string; under?: string; head?: string; total?: true; by: Record<string, number> };

// What comes off at each step, and what is left once it has. The heads under each level are the school's setting `finance.heads`.
const STEPS: { off: Level[]; id: string; left: string; under?: string }[] = [
  { off: ["children", "teaching"], id: "cm1", left: "Gross profit (CM1)", under: "After teachers and what the children use" },
  { off: ["campus"], id: "cm2", left: "CM2", under: "After running the campuses" },
  { off: ["central"], id: "ebitda", left: "EBITDA", under: "After the office" },
  { off: ["depreciation", "interest"], id: "pbt", left: "Profit before tax", under: "After depreciation and interest" },
  { off: ["tax"], id: "pat", left: "Profit after tax (PAT)", under: "Provisional until the accountant's tax and depreciation" },
];

/** Every line of the profit and loss of the months `from` to `to`, of one entity or all. */
export async function linesOf(from: string, to: string, entity: string | null): Promise<Line[]> {
  const [{ g }] = await sql<{ g: Line[] }[]>`select public.finance_pnl_get(${`${from}-01`}::date, ${`${to}-01`}::date, ${entity}::uuid) as g`;
  return g;
}

export type Month = { month: string; lines: Line[] };
/** The same, a month at a time: a period, the one before it and the trend are all added up from these, so they always agree. */
export async function linesByMonth(from: string, to: string, entity: string | null): Promise<Month[]> {
  return sql<Month[]>`
    select to_char(m, 'YYYY-MM') as month, public.finance_pnl_get(m::date, m::date, ${entity}::uuid) as lines
    from generate_series(${`${from}-01`}::date, ${`${to}-01`}::date, interval '1 month') m order by m`;
}

/** The rows from income down to profit after tax, what is left at each step, and what was bought to keep. */
export function levels(lines: Line[]) {
  const sum = (ls: Line[]) => {
    const by: Record<string, number> = {};
    for (const l of ls) for (const k of [l.business, "all"]) by[k] = (by[k] ?? 0) + (l.side === "cost" ? -l.amount : l.amount);
    return by;
  };
  const byHead = (of: Level[], sign: 1 | -1): Row[] => {
    const mine = lines.filter((l) => of.includes(l.level));
    return [...new Set(mine.map((l) => l.head))].map((head) => ({ id: `${sign}:${head}`, what: head, head, by: Object.fromEntries(Object.entries(sum(mine.filter((l) => l.head === head))).map(([k, n]) => [k, n * sign])) }));
  };
  const income = sum(lines.filter((l) => l.side === "income"));
  const rows: Row[] = [...byHead(["income"], 1), { id: "income", what: "Income", total: true, by: income }];
  const left: Record<string, Record<string, number>> = {};
  STEPS.forEach((s, i) => {
    const off = STEPS.slice(0, i + 1).flatMap((x) => x.off);
    left[s.id] = sum(lines.filter((l) => l.side === "income" || off.includes(l.level)));
    rows.push(...byHead(s.off, -1), { id: s.id, what: s.left, under: s.under, total: true, by: left[s.id] });
  });
  return { rows, income, left, kept: byHead(["asset", "advance"], -1) };
}
