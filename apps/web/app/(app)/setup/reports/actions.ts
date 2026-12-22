"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { practiceSite, setSeen } from "@/lib/feedback";
import { isSeen } from "@/lib/feedback-words";
import { mustHold } from "@/lib/rights";
import { isOwner } from "../../messages/data";

/** A founder's word on a report (ADR 0289): will do, done, not now, or back to waiting. On the live list only: the practice site's own
 *  list follows it. */
export async function decide(form: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("setup");
  if (!me.id || practiceSite() || !(await isOwner(me.id))) throw new Error("Not yours to do.");
  const [id, seen] = [String(form.get("id") ?? ""), String(form.get("seen") ?? "")];
  if (!/^[0-9a-f-]{36}$/i.test(id) || !isSeen(seen)) throw new Error("Nothing was changed.");
  await setSeen(id, seen);
  revalidatePath("/setup/reports");
}
