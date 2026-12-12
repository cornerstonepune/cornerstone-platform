"use server";

// Upload claims (ADR 0220): the file checked, then the rows kept filed, each step only for whoever holds Money; the engine says which campuses a
// person files for and suggests each category (lib/bulk-send.ts).
import { checkBulk, saveBulk, type CheckState, type SaveState } from "@/lib/bulk-send";
import { requireStaff } from "@/lib/auth";
import { mustHold } from "@/lib/rights";

export async function checkClaims(_prev: CheckState, form: FormData): Promise<CheckState> {
  await requireStaff();
  await mustHold("money");
  return checkBulk("expenses", form);
}

export async function saveClaims(_prev: SaveState, form: FormData): Promise<SaveState> {
  await requireStaff();
  await mustHold("money");
  return saveBulk("expenses", form, "/money");
}
