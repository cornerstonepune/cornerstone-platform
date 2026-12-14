"use server";

import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { parentForm, type Answers } from "@/lib/joining-form";
import { requireParent } from "@/lib/parent-session";

/** A refusal travels as a code in `?refused=`, never as words: 'missing' a needed answer, 'wrong' an answer the question
 *  does not take, 'parts' a part still to fill before signing, 'failed' anything else the database refused. */
function refusalOf(e: unknown): string | null {
  const code = typeof e === "object" && e !== null ? (e as { code?: unknown }).code : undefined;
  if (code === "23514") return "missing";
  if (code === "22023") return "wrong";
  if (code === "42501" || code === "22P02") return "failed";
  return null;
}

/** One part of the joining form, as the page posted it (ADR 0234): each of the part's questions read from the form by its
 *  kind (a yes/no as true/false, a list of ticks, else the words), then `pii.parent_joining_form_save`. On to the next part,
 *  or the signature after the last; back to the same part with `?refused=` when the database refuses. */
export async function savePart(form: FormData): Promise<void> {
  const me = await requireParent();
  const child = String(form.get("child") ?? "");
  const code = String(form.get("part") ?? "");
  const f = await parentForm(me.id, child);
  const parts = f?.questions.parts ?? [];
  const i = parts.findIndex((p) => p.code === code);
  if (!f || i < 0) redirect("/parent");
  const answers: Answers = {};
  for (const q of parts[i].questions) {
    if (q.kind === "yesno") {
      const v = form.get(q.key);
      if (v === "yes" || v === "no") answers[q.key] = v === "yes";
    } else if (q.kind === "multi") {
      answers[q.key] = form.getAll(q.key).map(String);
    } else {
      answers[q.key] = String(form.get(q.key) ?? "");
    }
  }
  // a detail asked only when its yes/no is yes is dropped when the answer is no (the page hides it, but posts it)
  for (const q of parts[i].questions) if (q.when && answers[q.when] !== true) answers[q.key] = "";
  // an optional part left empty is skipped, not saved
  const empty = Object.values(answers).every((v) => (Array.isArray(v) ? v.length === 0 : typeof v === "string" ? v.trim() === "" : false));
  if (parts[i].optional && empty) redirect(`/parent/joining?${new URLSearchParams({ child, part: parts[i + 1]?.code ?? "sign" })}`);
  const back = (refused: string) => `/parent/joining?${new URLSearchParams({ child, part: code, refused })}`;
  let to: string;
  try {
    await sql`select pii.parent_joining_form_save(${me.id}, ${child}::uuid, ${code}, ${sql.json(answers)})`;
    to = `/parent/joining?${new URLSearchParams({ child, part: parts[i + 1]?.code ?? "sign" })}`;
  } catch (e) {
    const r = refusalOf(e);
    if (!r) throw e;
    to = back(r);
  }
  redirect(to);
}

/** The signature: the parent's typed name under the school's declaration, once every needed part is saved. */
export async function signForm(form: FormData): Promise<void> {
  const me = await requireParent();
  const child = String(form.get("child") ?? "");
  const name = String(form.get("name") ?? "");
  let to: string;
  try {
    await sql`select pii.parent_joining_form_save(${me.id}, ${child}::uuid, 'sign', ${sql.json({ name })})`;
    to = `/parent/joining?${new URLSearchParams({ child, part: "done" })}`;
  } catch (e) {
    const r = refusalOf(e);
    if (!r) throw e;
    to = `/parent/joining?${new URLSearchParams({ child, part: "sign", refused: r === "missing" ? "parts" : r })}`;
  }
  redirect(to);
}
