"use server";

import { revalidatePath } from "next/cache";
import type { Saved } from "@/components/edit-window";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";
import { refusal } from "@/lib/work";

/** The write, then the pages read again; the database's own founder rule answers last, and its refusal is said as it is. */
async function kept(write: () => Promise<unknown>, said: string): Promise<Saved> {
  try {
    await write();
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
  revalidatePath("/setup/finance", "layout");
  return { ok: true, said };
}


export async function setGstEntity(entity: string, address: string, prefix: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_gst_entity_set(${entity}::uuid, ${address}, ${prefix})`, "Saved.");
}
export async function setGstBusiness(code: string, sac: string, rate: string, why: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_gst_business_set(${code}, ${sac}, ${rate || null}::numeric, ${why})`, "Saved.");
}
export async function issueInvoices(entity: string, month: string, count: number, tax: number): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_invoices_issue(${entity}::uuid, ${`${month}-01`}::date, ${count}::int, ${tax}::numeric)`, "Issued.");
}
export async function undoInvoice(id: string, why: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_invoice_undo(${id}::uuid, ${why})`, "The credit note is issued.");
}
