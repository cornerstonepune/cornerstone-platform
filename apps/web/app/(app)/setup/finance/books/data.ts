import { sql } from "@/lib/db";
import type { Business } from "../words";

// Money by business (ADR 0282): a month by business, campus and entity, and its lines, through the owners' doors. The database adds every figure.
export type BookRow = { business: Business | null; campus: string | null; entity: string | null; due: number; received: number; claimed: number };
export type Line = { id: string; source: "charge" | "claim"; day: string; words: string; amount: number; family_id: string | null; paid: number; business: Business; campus_id: string | null; campus: string | null; entity_id: string | null; entity: string | null; why: string | null };
export type Campus = { id: string; name: string };

export async function books(month: string | null): Promise<{ month: string; rows: BookRow[] }> {
  const [r] = await sql<{ g: { month: string; rows: BookRow[] } }[]>`select public.finance_books_get(${month ? `${month}-01` : null}::date) as g`;
  return r.g;
}
export async function linesOf(month: string, business: Business | null): Promise<Line[]> {
  const [r] = await sql<{ g: Line[] }[]>`select public.finance_lines_get(${`${month}-01`}::date, ${business}) as g`;
  return r.g;
}
export async function campuses(): Promise<Campus[]> {
  return sql<Campus[]>`select id::text, name from campus where tenant_id = public.my_tenant() order by name`;
}

// The fee register (ADR 0303): every fee and payment of some months, and where each family stands at their end.
export type State = "stands" | "reversed" | "reversal";
export type Fee = { id: string; day: string; family_id: string; family_no: number; child_no: number | null; family: string | null; child: string | null; words: string; year: string; business: Business | null; entity: string | null; amount: number; left: number; state: State };
export type Receipt = { id: string; day: string; family_id: string; family_no: number; family: string | null; receipt: string | null; route: string; reference: string | null; amount: number; for: string | null; state: State };
export type Standing = { id: string; family_no: number; family: string | null; due: number; received: number; unpaid: number; ahead: number; next_year: number; spare: number };
export type Register = { from: string; to: string; at: string; charges: Fee[]; payments: Receipt[]; families: Standing[] };

/** `fees`: the fee lines too, which the page does not show and the file does. */
export async function register(from: string, to: string, fees = false): Promise<Register> {
  const [r] = await sql<{ g: Register }[]>`select public.finance_register_get(${`${from}-01`}::date, ${`${to}-01`}::date, ${fees}) as g`;
  return r.g;
}
