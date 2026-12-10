"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { deciding, mustBeMine, mustSee } from "@/lib/decides";
import { seesSheet } from "@/lib/reach";
import { childSection } from "@/lib/scope";
import { sql } from "@/lib/db";
import { engineSend, markWhatTrustSettles } from "@/lib/engine";
import { makePaper, readDraw } from "@/lib/next-paper";
import { paperScreenOf } from "@/lib/queries-assessment-extras";
import { mustHold } from "@/lib/rights";

const UUID = /^[0-9a-f-]{36}$/;

/** A person stands behind the machine's marking of this child's papers: every candidate the
 *  marker could settle becomes evidence, and the map is rebuilt from it. */
export async function confirmChild(formData: FormData): Promise<void> {
  await mustHold("children");
  const me = await deciding("answers");
  const id = String(formData.get("child_id") ?? "");
  if (!UUID.test(id)) redirect("/children");
  await mustBeMine(me, "answers", [await childSection(id)]);
  // only the papers this person sees: a subject or an upload not theirs is left for whoever it belongs to
  const [{ n }] = await sql<{ n: number }[]>`
    select coalesce(sum(confirm_results(${id}::uuid, ${me.email}, c.id)), 0)::int as n
    from capture c join sheet_instance si on si.id = c.sheet_instance_id
    where si.child_id = ${id}::uuid and c.superseded_by is null and ${seesSheet(me, sql`si.id`)}`;
  const marked = await markWhatTrustSettles(); // a sign-off may be what earns a kind the reader's trust
  revalidatePath(`/growth/${id}`);
  revalidatePath("/children/assessments");
  redirect(`/growth/${id}?confirmed=${n}${marked ? "" : "&later=1"}`);
}

/** A person settles one answer the machine could not read or mark. */
export async function resolveOne(formData: FormData): Promise<void> {
  await mustHold("children");
  const me = await deciding("answers");
  const id = String(formData.get("result_id") ?? "");
  const child = String(formData.get("child_id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!UUID.test(id) || !UUID.test(child)) redirect("/children");
  await mustSee(me, "answers", [{ result: id }, { child }]);
  if (!["correct", "wrong", "blank"].includes(status))
    redirect(`/growth/${child}?error=resolve`);
  await sql`select resolve_result(${id}::uuid, ${status}, '{}'::text[], ${me.email})`;
  revalidatePath(`/growth/${child}`);
  redirect(`/growth/${child}?resolved=1`);
}

/** A teacher approves the child's next paper, proposed from their own ladder (goals/s11-focus-paper.yaml,
 *  u2-children.yaml), or makes a new one in place of the week's (goals/home-assessment-remake.yaml). The engine
 *  proposes and prints the questions the teacher saw (goals/preview-before-print.yaml); this is the approval, in the
 *  person's name. */
export async function approveNextPaper(formData: FormData): Promise<void> {
  await mustHold("children");
  const me = await deciding("home_papers");
  const id = String(formData.get("child_id") ?? "");
  const week = String(formData.get("week") ?? "");
  const replaces = String(formData.get("replaces") ?? "") || undefined;
  const draw = readDraw(String(formData.get("draw") ?? ""));
  const seen = String(formData.get("seen") ?? "");
  if (!UUID.test(id) || !/^\d{4}-W\d{2}$/.test(week) || !seen) redirect("/children");
  await mustBeMine(me, "home_papers", [await childSection(id)]);
  const { qr, changed } = await makePaper(id, week, me.email, { draw, seen }, undefined, replaces);
  revalidatePath(`/growth/${id}`);
  // the questions shown are no longer what would print: nothing printed, and the page shows them as they are now
  if (changed) redirect(`/growth/${id}?tab=home&draw=${draw}&changed=1`);
  // made: the educator lands on its review page, its questions to remove or add (goals/paper_review_add_remove.yaml);
  // a colleague's click made a newer one first (or this one was clicked twice): the page shows who approved it
  redirect((qr && (await paperScreenOf({ qr }, me))?.href) || `/growth/${id}?tab=home`);
}

/** An educator asks for the parent report to be written from the child's signed-off answers (goals/w4c-parent-report.yaml).
 *  The engine writes it and holds it to the facts; a draft that breaks them is never kept, and the page says why. */
export async function writeParentReport(formData: FormData): Promise<void> {
  await mustHold("children");
  const me = await deciding("reports");
  const id = String(formData.get("child_id") ?? "");
  if (!UUID.test(id)) redirect("/children");
  await mustBeMine(me, "reports", [await childSection(id)]);
  const r = await engineSend(`/child/${id}/parent-report`, {
    by: me.email,
  }).catch(() => null);
  // the engine answers at once and writes after: the page watches the run it names
  const run = r?.ok
    ? ((await r.json().catch(() => null)) as { run_id?: string } | null)?.run_id
    : null;
  revalidatePath(`/growth/${id}/parent`);
  redirect(
    `/growth/${id}/parent${run ? `?writing=${run}` : `?error=${r?.status ?? "down"}`}`,
  );
}

/** An educator approves the parent report, in their own name; only then is it the parents' to read. */
export async function approveParentReport(formData: FormData): Promise<void> {
  await mustHold("children");
  const me = await deciding("reports");
  const id = String(formData.get("child_id") ?? "");
  const note = String(formData.get("note_id") ?? "");
  if (!UUID.test(id) || !UUID.test(note)) redirect("/children");
  await mustBeMine(me, "reports", [await childSection(id)]);
  const r = await engineSend(`/child/${id}/parent-report/${note}/approve`, {
    by: me.email,
  }).catch(() => null);
  revalidatePath(`/growth/${id}/parent`);
  redirect(
    `/growth/${id}/parent${r?.ok ? "?approved=1" : `?error=${r?.status ?? "down"}`}`,
  );
}

/** An educator's own words become the report: the draft's every part, the child's name turned back into [child] so
 *  no name is stored (rule 6), held by the engine to the same facts as the model's words. */
export async function editParentReport(formData: FormData): Promise<void> {
  await mustHold("children");
  const me = await deciding("reports");
  const id = String(formData.get("child_id") ?? "");
  const note = String(formData.get("note_id") ?? "");
  if (!UUID.test(id) || !UUID.test(note)) redirect("/children");
  await mustBeMine(me, "reports", [await childSection(id)]);
  const name = String(formData.get("name") ?? "").trim();
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const named = name ? new RegExp(`\\b${escaped}\\b`, "g") : null;
  const back = (v: FormDataEntryValue | null | undefined) =>
    (named
      ? String(v ?? "").replace(named, "[child]")
      : String(v ?? "")
    ).trim();
  const all = (k: string) => formData.getAll(k);
  const draft = {
    summary: back(formData.get("summary")),
    can_do: all("can_do_id").map((c, i) => ({
      id: String(c),
      sentence: back(all("can_do_text")[i]),
    })),
    working_on: all("working_id").map((w, i) => ({
      id: String(w),
      explanation: back(all("working_text")[i]),
    })),
    at_home: all("at_home").map(back).filter(Boolean),
  };
  const r = await engineSend(`/child/${id}/parent-report/${note}/edit`, {
    by: me.email,
    draft,
  }).catch(() => null);
  revalidatePath(`/growth/${id}/parent`);
  if (r?.ok) redirect(`/growth/${id}/parent?edited=1`);
  const problems =
    r?.status === 422
      ? ((
          (await r.json().catch(() => null)) as {
            detail?: { problems?: string[] };
          } | null
        )?.detail?.problems ?? [])
      : [];
  redirect(
    `/growth/${id}/parent?edit=1&${problems.length ? `problems=${encodeURIComponent(problems.slice(0, 5).join("\n"))}` : `error=${r?.status ?? "down"}`}`,
  );
}
