import { sql } from "@/lib/db";
import type { Business } from "../words";

// The Tally files (ADR 0288), through the owners' doors: each entity's month as balanced debits (+) and credits (-).
export type Wait = "early" | "running" | "order" | "bank" | "unsaid" | "pay";
export type Entry = { key: string; dated: string; ledger: string; grp: string; business: Business | null; amount: number; about: string };
export type EntityFile = {
  id: string; name: string; takes_fees: boolean; books_from: string; names: Record<string, string>;
  closed: { at: string; who: string | null } | null; waits: Wait[]; lines: Entry[];
};
export type Files = { month: string; now: string; entities: EntityFile[] };

export async function filesOf(month: string | null): Promise<Files> {
  const [r] = await sql<{ g: Files }[]>`select public.finance_file_get(${month ? `${month}-01` : null}::date) as g`;
  return r.g;
}
/** A sum of rupees without the dust of binary fractions. */
export const sum = (n: number[]) => Math.round(n.reduce((t, x) => t + x, 0) * 100) / 100;
export const debits = (lines: Entry[]) => sum(lines.filter((l) => l.amount > 0).map((l) => l.amount));
