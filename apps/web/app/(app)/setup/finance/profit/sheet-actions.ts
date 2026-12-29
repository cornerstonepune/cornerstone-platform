"use server";

// The balance sheet's saves (ADR 0311). Each checks the right here and is refused again by its door in the database unless the person is a founder.
import { revalidatePath } from "next/cache";
import type { Saved } from "@/components/edit-window";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";
import { refusal } from "@/lib/work";

async function kept(write: () => Promise<unknown>, said: string): Promise<Saved> {
  try {
    await write();
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
  revalidatePath("/setup/finance", "layout");
  return { ok: true, said };
}

/** A company's balances on the day before `start` ("YYYY-MM"), the month its books begin. */
export async function saveOpening(entity: string, start: string, figures: Record<string, number>, why: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  if (!/^\d{4}-\d{2}$/.test(start)) return { ok: false, said: "Choose the month the books start." };
  return kept(() => sql`select public.finance_opening_save(${entity}::uuid, (${`${start}-01`}::date - 1), ${sql.json(figures)}, ${why})`, "Saved.");
}

export async function addEntry(entity: string, kind: string, month: string, amount: number, business: string, note: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, said: "Choose the month." };
  return kept(() => sql`select public.finance_entry_add(${entity}::uuid, ${kind}, ${`${month}-01`}::date, ${amount}::numeric, ${business}, ${note})`, "Added.");
}

export async function undoEntry(id: string, why: string): Promise<Saved> {
  await requireStaff();
  await mustHold("finance");
  return kept(() => sql`select public.finance_entry_undo(${id}::uuid, ${why})`, "Taken back.");
}
