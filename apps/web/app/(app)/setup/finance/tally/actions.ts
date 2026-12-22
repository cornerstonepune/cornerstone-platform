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

export async function closeFile(entity: string, month: string, count: number, total: number): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_file_close(${entity}::uuid, ${`${month}-01`}::date, ${count}::int, ${total}::numeric)`, "Closed.");
}
export async function setBank(entity: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_file_bank_set(${entity || null}::uuid)`, "Saved.");
}
export async function nameLedger(entity: string, ledger: string, name: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_file_name_set(${entity}::uuid, ${ledger}, ${name})`, "Saved.");
}
