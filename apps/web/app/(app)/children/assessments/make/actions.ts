"use server";

import { mustHold } from "@/lib/rights";
import { EngineDown, engineSend } from "@/lib/engine";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { papersCte } from "@/lib/queries-papers";
import { assessmentHref } from "@/lib/assessment-ui";
import { deciding, mustBeMine } from "@/lib/decides";
import { childrenSections } from "@/lib/scope";
import { batchQuery, makeBatch, readBatch, UUID } from "@/lib/maker";

const WEEK = /^\d{4}-W\d{2}$/;

/** The papers the educator has just seen, made and approved in their name exactly as seen (goals/m3-the-maker.yaml,
 *  goals/preview-before-print.yaml). The same form
 *  sent twice makes them once (`once`, one per page drawn); a batch the engine refuses comes back with its words, and
 *  one it did not answer on comes back with the same `once`, so sending it again cannot make the papers twice. */
export async function makePapers(formData: FormData): Promise<void> {
  await mustHold("assessments");
  const week = String(formData.get("week") ?? "");
  const once = String(formData.get("once") ?? "");
  const seen = String(formData.get("seen") ?? "");
  const batch = readBatch((k) => formData.getAll(k).map(String), week);
  if (!batch || !batch.children.length || !WEEK.test(week) || !UUID.test(once) || !seen) redirect("/children/assessments?make=class");
  // a home assessment is the home papers' decision; a class practice or assessment, the class papers'
  const kind = batch.kind === "focus" ? "home_papers" : "class_papers";
  const me = await deciding(kind);
  await mustBeMine(me, kind, [batch.section, ...(await childrenSections(batch.children))]);
  // made from the Assessments screen: the papers are only made, at Created, and the person approves the pack on its own screen
  const out = await makeBatch(batch, me.email, once, seen, false);
  if ("why" in out) {
    const q = batchQuery(batch);
    if (out.unsure) q.set("once", once);
    q.set("why", out.why);
    q.set("make", "class");
    redirect(`/children/assessments?${q}`);
  }
  revalidatePath("/children/assessments");
  // the assessment just made is opened, at Created
  if (out.made.qrs[0]) {
    const [r] = await sql<{ kind: string; section: string | null; week: string | null; set_key: string | null }[]>`
      with ${papersCte()} select kind, section, week, set_key from papers where qr = ${out.made.qrs[0]} limit 1`;
    if (r) {
      const key = [r.kind, r.section ?? "", r.week ?? "", r.set_key ?? ""].join("~");
      // a paper made with its own name is listed by it too (ADR 0249): the name is the assessment's, as Name this assessment gives it
      if (batch.title)
        await engineSend("/assessment/name", { key, name: batch.title, by: me.email }).catch((e) => {
          if (!(e instanceof EngineDown)) throw e;
        });
      redirect(assessmentHref(key));
    }
  }
  redirect(`/children/assessments?class=${encodeURIComponent(batch.section)}`);
}
