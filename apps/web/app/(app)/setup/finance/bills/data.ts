import { sql } from "@/lib/db";
import type { Business } from "../words";

// Bills and rent (ADR 0285), through the owners' doors: a month's bills with every unpaid one, what a bill can be for, and the entities whose TDS is on.
export type Bill = {
  id: string; vendor: string; kind: string; bill_no: string | null; billed_on: string; due_on: string; for_month: string; amount: number; gst_amount: number;
  business: Business; campus_id: string | null; campus: string | null; entity_id: string; entity: string; note: string | null;
  paid_on: string | null; paid_ref: string | null; tds_amount: number; state: "unpaid" | "late" | "paid" | "cancelled"; cancelled_why: string | null; who: string | null;
};
export type Bills = { month: string; today: string; kinds: string[]; tds: string[]; bills: Bill[] };

export async function billsOf(month: string | null): Promise<Bills> {
  const [r] = await sql<{ g: Bills }[]>`select public.finance_bills_get(${month ? `${month}-01` : null}::date) as g`;
  return r.g;
}
