"use server";

// Upload catalogue items (ADR 0220): the file checked, then the rows kept saved, each step only for whoever holds School setup; the engine lets a
// coordinator or above add and fill items (lib/bulk-send.ts).
import { checkBulk, saveBulk, type CheckState, type SaveState } from "@/lib/bulk-send";
import { requireStaff } from "@/lib/auth";
import { mustHold } from "@/lib/rights";

export async function checkCatalogue(_prev: CheckState, form: FormData): Promise<CheckState> {
  await requireStaff();
  await mustHold("setup");
  return checkBulk("catalogue", form);
}

export async function saveCatalogue(_prev: SaveState, form: FormData): Promise<SaveState> {
  await requireStaff();
  await mustHold("setup");
  return saveBulk("catalogue", form, "/setup/catalogue");
}
