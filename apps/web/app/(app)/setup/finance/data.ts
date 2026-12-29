import { sql } from "@/lib/db";
import { BASES, BUSINESSES, EARNERS, ITEMS, MONTH, type Basis, type Business, type Item } from "./words";

// Finance setup's reads (ADR 0281), through the one door that answers only a founder. The tables are in `pii`, out of the website's reach.

export type Entity = { id: string; name: string };
export type BusinessRow = { code: Business; entity_id: string | null; gst_taxable: boolean };
export type SwitchRow = { entity_id: string; item: Item; on: boolean; since: string | null; registration_no: string | null; next_on: boolean | null; next_from: string | null };
/** One answer to how shared costs are split, from a month ("YYYY-MM") until the next one; percents. */
export type Split = { basis: Basis; from: string } & Partial<Record<(typeof EARNERS)[number], number>>;
export const splitWords = (s: Partial<Record<string, unknown>>) => EARNERS.filter((b) => Number(s[b]) > 0).map((b) => `${BUSINESSES[b].name} ${s[b]}%`).join(", ");
type Kept = { id: string; what: string; row_id: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; at: string; reason: string | null; who: string | null };
export type Setup = { month: string; entities: Entity[]; businesses: BusinessRow[]; switches: SwitchRow[]; split: Split[]; changes: Change[] };
export type Change = { id: string; when: string; who: string; what: string; why: string };

/** Whether the person is one of the founders: the database's own rule, whatever a role is given on Roles and access. */
export async function mayFinance(): Promise<boolean> {
  const [r] = await sql<{ ok: boolean }[]>`select public.finance_may() as ok`;
  return r?.ok === true;
}

const say = (c: Kept, named: (id: unknown) => string): string => {
  const a = c.after ?? {};
  const b = c.before;
  if (c.what === "finance_switch") return `${ITEMS[c.row_id as Item]?.name ?? c.row_id} ${a.on ? "on" : "off"} from ${MONTH(String(a.from))} for ${named(a.entity_id)}`;
  if (c.what === "finance_shared") return `${BASES[c.row_id as Basis]?.name ?? c.row_id}: ${splitWords(a)} from ${MONTH(String(a.from))}`;
  if (c.what === "finance_business") return `${BUSINESSES[c.row_id as Business]?.name ?? c.row_id}: ${named(a.entity_id)}, ${a.gst_taxable ? "taxable" : "not taxable"}${b ? ` (was ${named(b.entity_id)}, ${b.gst_taxable ? "taxable" : "not taxable"})` : ""}`;
  return b ? `${b.name} renamed ${a.name}` : `${a.name} added`;
};

export async function financeSetup(): Promise<Setup> {
  const [r] = await sql<{ g: Omit<Setup, "changes"> & { changes: Kept[] } }[]>`select public.finance_setup_get() as g`;
  const named = (id: unknown) => r.g.entities.find((e) => e.id === id)?.name ?? "an entity";
  return { ...r.g, changes: r.g.changes.map((c) => ({ id: c.id, when: c.at, who: c.who ?? "The school", what: say(c, named), why: c.reason ?? "" })) };
}
