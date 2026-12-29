"use server";

import { revalidatePath } from "next/cache";
import type { Saved } from "@/components/edit-window";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";
import { refusal } from "@/lib/work";

export type BillFields = { vendor: string; kind: string; bill_no: string; billed_on: string; due_on: string; for_month: string; amount: string; gst: string; business: string; campus: string; entity: string; note: string };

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

export async function addBill(b: BillFields): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(
    () => sql`select public.finance_bill_add(${b.vendor}, ${b.kind}, ${b.bill_no || null}, ${b.billed_on || null}::date, ${b.due_on || null}::date, ${`${b.for_month}-01`}::date,
      ${b.amount || null}::numeric, ${b.gst || null}::numeric, ${b.business}, ${b.campus || null}::uuid, ${b.entity || null}::uuid, ${b.note || null})`,
    "Bill added.",
  );
}
export async function payBill(id: string, on: string, ref: string, tds: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_bill_pay(${id}::uuid, ${on || null}::date, ${ref}, ${tds || null}::numeric)`, "Marked paid.");
}
export async function cancelBill(id: string, why: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_bill_cancel(${id}::uuid, ${why})`, "Cancelled.");
}
export async function saveVendor(id: string, pan: string, gstin: string, kind: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_vendor_save(${id}::uuid, ${pan}, ${gstin}, ${kind})`, "Saved.");
}
