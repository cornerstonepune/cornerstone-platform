"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { engineSend } from "@/lib/engine";
import { mustHold } from "@/lib/rights";

// The Curriculum Studio's one write (#1392, ADR 0211): a person's fix to what a step made, sent to the engine's `POST /studio/fixes`, which
// changes the real row and keeps the fix in one transaction, and checks the `curriculum` right again.
const BACK = /^\/setup\/curriculum\/studio\/[0-9a-f-]{36}(\?[\w=&%.-]*)?$/;
const said = (form: FormData, k: string) => String(form.get(k) ?? "");

/** The change a fix carries, by its step: a reword (step 3), a link kept, changed, removed or added (step 4), a move to a unit (step 5). */
function changeOf(form: FormData): Record<string, string> {
  const step = said(form, "step");
  if (step === "objectives") return { wording: said(form, "wording").trim() };
  if (step === "units") return { unit: said(form, "unit") };
  const change: Record<string, string> = { action: said(form, "action") };
  for (const k of ["lo", "statement", "fit"]) if (form.get(k) != null) change[k] = said(form, k);
  return change;
}

export async function saveFix(form: FormData): Promise<void> {
  await mustHold("curriculum");
  const me = await requireStaff();
  const res = await engineSend("/studio/fixes", {
    actor: me.email,
    build: said(form, "build"),
    step: said(form, "step"),
    kind: said(form, "kind"),
    key: said(form, "key"),
    change: changeOf(form),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { detail?: string }).detail ?? "The engine did not take this fix.");
  const back = said(form, "back");
  revalidatePath("/setup/curriculum/studio");
  redirect(BACK.test(back) ? back : "/setup/curriculum/studio");
}
