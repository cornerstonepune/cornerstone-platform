"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { engineSend } from "@/lib/engine";
import { mustHold } from "@/lib/rights";

// The Curriculum Studio's one write (#1392, ADR 0211): a person's fix to what a step made, sent to the engine's `POST /studio/fixes`, which
// changes the real row and keeps the fix in one transaction, and checks the `curriculum` right again.
const BACK = /^\/setup\/curriculum\/studio\/[0-9a-f-]{36}(\/lessons\/[\w.-]+|\/prompt\/[\w-]+)?(\?[\w=&%.-]*)?$/;
const said = (form: FormData, k: string) => String(form.get(k) ?? "");

/** The change a fix carries, by its step: a reword (step 3), a link kept, changed, removed or added (step 4), a move to a unit (step 5), a
 *  lesson's line rewritten (step 6: a part's numbered line, or its outcome, mistake or say-back). */
function changeOf(form: FormData): Record<string, string | number> {
  const step = said(form, "step");
  if (step === "objectives") return { wording: said(form, "wording").trim() };
  if (step === "lessons") return { part: said(form, "part"), ...(form.get("line") ? { line: Number(said(form, "line")) } : {}), text: said(form, "text").trim() };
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

async function sent(res: Response, refused: string): Promise<void> {
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { detail?: string }).detail ?? refused);
}

/** Start one step of the build (#1393), or only the rows named (`only`, step 6's refused objectives), through the engine's `POST /studio/runs`,
 *  which checks the right again, prices it and refuses above the campaign's cap before anything is spent. */
export async function startStep(form: FormData): Promise<void> {
  await mustHold("curriculum");
  const me = await requireStaff();
  const only = said(form, "only");
  await sent(await engineSend("/studio/runs", { actor: me.email, build: said(form, "build"), step: said(form, "step"), only: only ? [only] : [] }), "The engine did not start this step.");
  back(form);
}

/** Pause a running step: the engine stops it before its next item, keeping what it made. */
export async function pauseRun(form: FormData): Promise<void> {
  await mustHold("curriculum");
  const me = await requireStaff();
  await sent(await engineSend(`/studio/runs/${encodeURIComponent(said(form, "run"))}/pause`, { actor: me.email }), "The engine did not pause this run.");
  back(form);
}

function back(form: FormData): never {
  const to = said(form, "back");
  revalidatePath("/setup/curriculum/studio");
  redirect(BACK.test(to) ? to : "/setup/curriculum/studio");
}

/** Sign ONE lesson at the version the person read (#1396), through the engine's `POST /studio/lessons/sign`, which applies ADR 0200's
 *  setting: the subject's named signer alone while it is on, an educator then the signer's countersign once it is off. No sign-all. */
export async function signLesson(form: FormData): Promise<void> {
  await mustHold("curriculum");
  const me = await requireStaff();
  await sent(
    await engineSend("/studio/lessons/sign", {
      actor: me.email,
      build: said(form, "build"),
      lesson: said(form, "lesson"),
      version: Number(said(form, "version")),
      seen: said(form, "seen"),
    }),
    "The engine did not take this signature.",
  );
  back(form);
}

/** The prompt page's writes (#1395): each goes to the engine, which checks the right again. A new sheet version is kept as a draft (never live)
 *  and as a prompt fix; a try and a score are priced by code and refused above the campaign's cap before any call; a version goes live only when
 *  the engine finds its last score, made on today's core, at or above every bar, and refuses it when another version went live since the
 *  page was drawn (`was`). */
const build = (form: FormData) => encodeURIComponent(said(form, "build"));
const stepOf = (form: FormData) => encodeURIComponent(said(form, "step"));

export async function saveSheet(form: FormData): Promise<void> {
  await mustHold("curriculum");
  const me = await requireStaff();
  const base = said(form, "base");
  await sent(await engineSend(`/studio/builds/${build(form)}/prompts/${stepOf(form)}/drafts`, { actor: me.email, text: said(form, "text"), base: base ? Number(base) : null }), "The engine did not keep this draft.");
  back(form);
}

export async function trySheet(form: FormData): Promise<void> {
  await mustHold("curriculum");
  const me = await requireStaff();
  await sent(await engineSend(`/studio/builds/${build(form)}/prompts/${stepOf(form)}/tries`, { actor: me.email, version: Number(said(form, "version")) }), "The engine did not start this try.");
  back(form);
}

export async function scoreSheet(form: FormData): Promise<void> {
  await mustHold("curriculum");
  const me = await requireStaff();
  await sent(await engineSend(`/studio/builds/${build(form)}/prompts/${stepOf(form)}/scores`, { actor: me.email, version: Number(said(form, "version")) }), "The engine did not start this score.");
  back(form);
}

export async function makeSheetLive(form: FormData): Promise<void> {
  await mustHold("curriculum");
  const me = await requireStaff();
  const was = said(form, "was");
  await sent(await engineSend(`/studio/builds/${build(form)}/prompts/${stepOf(form)}/live`, { actor: me.email, version: Number(said(form, "version")), was: was ? Number(was) : null }), "The engine did not make this version live.");
  back(form);
}
