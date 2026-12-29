"use server";

import { revalidatePath } from "next/cache";
import type { Saved } from "@/components/edit-window";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";
import { refusal } from "@/lib/work";

export type SpendFields = { vendor: string; kind: string; month: string; business: string; campus: string; gst: string; note: string };

/** One write to the founders' side of the bank (ADR 0310): the database's own founder rule answers last, and its refusal is said as it is. */
async function kept(write: () => Promise<unknown>, said: string): Promise<Saved> {
  try {
    await write();
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
  revalidatePath("/fees/bank");
  revalidatePath("/setup/finance", "layout");
  return { ok: true, said };
}

export async function settle(line: string, bills: string[], pay: string[], tds: string): Promise<Saved> {
  await requireStaff();
  await mustHold("fees");
  await mustHold("finance");
  return kept(() => sql`select public.finance_bank_settle(${line}::uuid, ${bills}::uuid[], ${pay}::uuid[], ${tds || null}::numeric)`, "Matched.");
}
export async function spend(line: string, f: SpendFields): Promise<Saved> {
  await requireStaff();
  await mustHold("fees");
  await mustHold("finance");
  return kept(
    () => sql`select public.finance_bank_spend(${line}::uuid, ${f.vendor}, ${f.kind}, ${`${f.month}-01`}::date, ${f.business}, ${f.campus || null}::uuid, ${f.gst || null}::numeric, ${f.note || null})`,
    "Expense added.",
  );
}
export async function nameLine(way: "in" | "out", line: string, kind: string, business: string, note: string): Promise<Saved> {
  await requireStaff();
  await mustHold("fees");
  await mustHold("finance");
  return kept(() => sql`select public.finance_bank_kind(${way}, ${line}::uuid, ${kind}, ${business || null}, ${note || null})`, "Saved.");
}
export async function undo(way: "in" | "out", line: string, why: string): Promise<Saved> {
  await requireStaff();
  await mustHold("fees");
  await mustHold("finance");
  return kept(() => sql`select public.finance_bank_undo(${way}, ${line}::uuid, ${why})`, "Open again.");
}
