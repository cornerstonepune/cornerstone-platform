import { sql } from "@/lib/db";
import type { Row } from "./levels";

// The balance sheet's read (ADR 0311), through the founders' door. Above zero is owned, below is owed or the owners'; each company's lines add to zero.
type Side = "own" | "owe" | "owners";
export type SheetLine = { entity: string; code: string; side: Side; name: string; amount: number };
export type Company = {
  id: string; name: string; from: string | null; opening: Record<string, number> | null; waits: ("bank" | "unsaid" | "pay")[];
  bank: { books: number; says: number | null; on: string | null; unsaid: number; short: number; open: number | null };
  fees_then: number;
};
export type Spec = { code: string; side: Side; name: string };
export type AdjEntry = { id: string; entity: string; what: string; dated: string; amount: number; note: string | null; who: string | null };
export type BalanceSheet = { day: string; entities: Company[]; lines: SheetLine[]; spec: Spec[]; kinds: { code: string; name: string }[]; entries: AdjEntry[] };

export async function sheetOf(month: string): Promise<BalanceSheet> {
  const [{ g }] = await sql<{ g: BalanceSheet }[]>`select public.finance_sheet_get(${`${month}-01`}::date) as g`;
  return g;
}

const BLOCKS: { side: Side; total: string; under: string }[] = [
  { side: "own", total: "What we own", under: "Money, things and what others owe us" },
  { side: "owe", total: "What we owe", under: "To families, vendors, staff, the government and lenders" },
  { side: "owners", total: "Owners' money", under: "What is left: owned less owed" },
];

/** The sheet's rows: each block's lines, then its total. A column is a company, or `all`. */
export function sheetRows(lines: SheetLine[]): Row[] {
  return BLOCKS.flatMap(({ side, total, under }) => {
    const mine = lines.filter((l) => l.side === side);
    const by = (of: SheetLine[]) => {
      const sums: Record<string, number> = {};
      for (const l of of) sums[l.entity] = Math.round(((sums[l.entity] ?? 0) + (side === "own" ? l.amount : -l.amount)) * 100) / 100;
      return sums;
    };
    return [...[...new Set(mine.map((l) => l.name))].map((what) => ({ id: `${side}:${what}`, what, by: by(mine.filter((l) => l.name === what)) })), { id: side, what: total, under, total: true as const, by: by(mine) }];
  });
}

/** Companies as column heads: without "Private Limited", nor the first word when they all share it ("School Foundation", "Technologies"). */
export function shortNames(companies: { id: string; name: string }[]): { id: string; name: string }[] {
  const first = companies[0]?.name.split(" ")[0];
  const shared = companies.length > 1 && companies.every((c) => c.name.startsWith(`${first} `));
  return companies.map((c) => ({ id: c.id, name: (shared ? c.name.slice(first.length + 1) : c.name).replace(/ (Private Limited|Pvt\.? Ltd\.?)$/i, "") }));
}
