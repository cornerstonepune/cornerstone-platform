import { sql } from "@/lib/db";
import type { Business } from "../words";

// Bills and rent (ADR 0285), through the owners' doors: a month's bills with every unpaid one, what a bill can be for, and the entities whose TDS is on.
export type Bill = {
  id: string; vendor: string; kind: string; bill_no: string | null; billed_on: string; due_on: string; for_month: string; amount: number; gst_amount: number;
  business: Business; campus_id: string | null; campus: string | null; entity_id: string; entity: string; note: string | null;
  paid_on: string | null; paid_ref: string | null; tds_amount: number; state: "unpaid" | "late" | "paid" | "cancelled"; cancelled_why: string | null; who: string | null;
};
export type Bills = { month: string; today: string; kinds: string[]; tds: string[]; bills: Bill[] };

/** Whom the school pays (ADR 0313). `kind` is the usual head, or the last bill's; the sums are this accounting year's. */
export type Vendor = { id: string; no: number; name: string; pan: string | null; gstin: string | null; usual_kind: string | null; kind: string | null; business: Business | null; bills: number; billed: number; tds: number };

export async function vendorsOf(): Promise<Vendor[]> {
  const [r] = await sql<{ g: Vendor[] }[]>`select public.finance_vendors_get() as g`;
  return r.g;
}
export async function billsOf(month: string | null): Promise<Bills> {
  const [r] = await sql<{ g: Bills }[]>`select public.finance_bills_get(${month ? `${month}-01` : null}::date) as g`;
  return r.g;
}
