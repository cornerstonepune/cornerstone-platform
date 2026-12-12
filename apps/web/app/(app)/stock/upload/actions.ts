"use server";

// Upload a stock count (ADR 0220): the file checked, then the rows kept saved, each step only for whoever holds Stock; the engine says who keeps
// which store (lib/bulk-send.ts).
import { checkBulk, saveBulk, type CheckState, type SaveState } from "@/lib/bulk-send";
import { requireStaff } from "@/lib/auth";
import { mustHold } from "@/lib/rights";

export async function checkStock(_prev: CheckState, form: FormData): Promise<CheckState> {
  await requireStaff();
  await mustHold("stock");
  return checkBulk("stock", form);
}

export async function saveStock(_prev: SaveState, form: FormData): Promise<SaveState> {
  await requireStaff();
  await mustHold("stock");
  return saveBulk("stock", form, "/stock");
}
