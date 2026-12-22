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
