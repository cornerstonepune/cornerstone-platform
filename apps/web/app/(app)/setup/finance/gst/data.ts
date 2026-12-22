import { sql } from "@/lib/db";
import type { Business } from "../words";

// GST invoices (ADR 0285), through the owners' doors: what each entity and business puts on an invoice, what waits for one, and what a month issued.
export type GstEntity = { id: string; name: string; gstin: string | null; address: string | null; prefix: string | null };
export type GstBusiness = { code: Business; taxable: boolean; sac: string | null; rate: number | null };
export type Problem = "rate" | "entity" | "discount" | "address" | "early";
export type Waiting = {
  kind: "invoice" | "credit"; charge_id: string; entity_id: string; family_id: string; business: Business; for_month: string; what: string;
  rate: number | null; taxable: number | null; tax: number | null; total: number; problem: Problem | null;
};
export type Invoice = {
  id: string; kind: "invoice" | "credit"; number: string; issued_on: string; for_month: string; entity_id: string; family_id: string; business: Business;
  entity_name: string; entity_address: string; gstin: string; bill_to: string; child_name: string | null; what: string; sac: string; rate: number;
  taxable: number; cgst: number; sgst: number; total: number; why: string | null; who: string | null; undone: string | null; against: { number: string; issued_on: string } | null;
};
export type Gst = { month: string; now: string; entities: GstEntity[]; businesses: GstBusiness[]; left_out: number; waiting: Waiting[]; invoices: Invoice[] };

export async function gstOf(month: string | null): Promise<Gst> {
  const [r] = await sql<{ g: Gst }[]>`select public.finance_gst_get(${month ? `${month}-01` : null}::date) as g`;
  return r.g;
}
