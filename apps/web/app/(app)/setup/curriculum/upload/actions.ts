"use server";

// Upload curriculum objectives and activities (ADR 0220): the file checked, then the rows kept saved, each step only for whoever holds Curriculum;
// the engine lets only a coordinator add and fill them (lib/bulk-send.ts).
import { checkBulk, saveBulk, type CheckState, type SaveState } from "@/lib/bulk-send";
import { requireStaff } from "@/lib/auth";
import { mustHold } from "@/lib/rights";

export async function checkObjectives(_prev: CheckState, form: FormData): Promise<CheckState> {
  await requireStaff();
  await mustHold("curriculum");
  return checkBulk("objectives", form);
}

export async function saveObjectives(_prev: SaveState, form: FormData): Promise<SaveState> {
  await requireStaff();
  await mustHold("curriculum");
  return saveBulk("objectives", form, "/setup/curriculum");
}

export async function checkActivities(_prev: CheckState, form: FormData): Promise<CheckState> {
  await requireStaff();
  await mustHold("curriculum");
  return checkBulk("activities", form);
}

export async function saveActivities(_prev: SaveState, form: FormData): Promise<SaveState> {
  await requireStaff();
  await mustHold("curriculum");
  return saveBulk("activities", form, "/setup/curriculum");
}
