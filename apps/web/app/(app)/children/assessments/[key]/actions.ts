"use server";

import { mustHold } from "@/lib/rights";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { deciding, mustBeMine, mustSee } from "@/lib/decides";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { seesSheet } from "@/lib/reach";
import { EngineDown, engineSend } from "@/lib/engine";
import { SIGN_OFF_SAYS, signPaperOff } from "@/lib/sign-off";
import { levels } from "@/lib/levels";
import { assessmentHref } from "@/lib/assessment-ui";
import { prescriptionSection } from "@/lib/scope";

// What an educator says on one assessment: approve THIS pack, change ONE child's level before print, sign ONE paper off.
// Each acts on one pack or one row, never on several (UI-4 Done when 11).

const UUID = /^[0-9a-f-]{36}$/;
const KEY = /^(practice|assessment|evaluation|focus|custom|earlier)~[^~]{0,60}~[^~]{0,20}~.{0,2000}$/;
const WEEK = /^\d{4}-W\d{2}$/;

const keyOf = (f: FormData) => {
  const key = String(f.get("key") ?? "");
  if (!KEY.test(key)) redirect("/children/assessments");
  return key;
};
const go = (key: string, said?: string) => redirect(`${assessmentHref(key)}${said ? `?said=${encodeURIComponent(said.slice(0, 200))}` : ""}`);

/** This pack approved in the signer's name: the engine approves the class's papers of that kind and week, once. */
export async function approveThisPack(f: FormData): Promise<void> {
  await mustHold("assessments");
  const key = keyOf(f);
  const [kind, section, week] = key.split("~");
  const me = await deciding(kind === "focus" ? "home_papers" : "class_papers");
  if (!section || !WEEK.test(week)) redirect(assessmentHref(key));
  await mustBeMine(me, kind === "focus" ? "home_papers" : "class_papers", [section]);
  let said: string | undefined;
  try {
    const res = await engineSend("/week/approve", { section, week, kind, by: me.email });
    if (!res.ok) said = `The engine refused that (${res.status}). Nothing was approved.`;
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    said = "The engine is not answering; nothing was approved.";
  }
  revalidatePath("/children/assessments");
  go(key, said);
}

/** One child's level changed before print; kept as an override with who and why (the prescriber leaves that child alone). */
export async function changeLevel(f: FormData): Promise<void> {
  await mustHold("assessments");
  const key = keyOf(f);
  const sheet = String(f.get("sheet") ?? "");
  const difficulty = String(f.get("difficulty") ?? "");
  const reason = String(f.get("reason") ?? "").trim().slice(0, 300);
  const me = await deciding("class_papers");
  if (!UUID.test(sheet)) redirect(assessmentHref(key));
  const [p] = await sql<{ id: string }[]>`select id from prescription where sheet_instance_id = ${sheet}::uuid limit 1`;
  if (!p) redirect(assessmentHref(key));
  await mustBeMine(me, "class_papers", [await prescriptionSection(p.id)]);
  if (!(await levels()).order.includes(difficulty)) redirect(assessmentHref(key));
  if (!reason) go(key, "Say why the level changes; nothing was changed.");
  await sql`
    update prescription set difficulty = ${difficulty}, rule_fired = 'override', override_by = ${me.email},
      override_reason = ${reason}, updated_at = now()
    where id = ${p.id}::uuid`;
  revalidatePath(assessmentHref(key));
  go(key, `Changed to ${difficulty}.`);
}

/** One paper signed off: every answer on it becomes evidence in the signer's name. This paper only. */
export async function signOffPaper(f: FormData): Promise<void> {
  await mustHold("assessments");
  const key = keyOf(f);
  const me = await deciding("papers");
  const paper = String(f.get("paper_id") ?? "");
  if (!UUID.test(paper)) redirect(assessmentHref(key));
  await mustSee(me, "papers", [{ sheet: paper }]);
  const signed = await signPaperOff(me, paper);
  if (signed.said === "no-paper") redirect("/refused?kind=papers&paper=1");
  // never while an answer is left for a person to judge
  if (signed.said === "left") go(key, "Answers are still left to judge on that paper; nothing was signed off.");
  if (signed.said === "busy") go(key, SIGN_OFF_SAYS.busy);
  if (signed.said === "reread") go(key, `That paper ${SIGN_OFF_SAYS.reread}.`);
  // nor while a page of it may be another child's: said with the paper and the page, and the way to where a person chooses (`whose`)
  if (signed.said === "page") {
    const paperSaid = signed.roll ? `Roll ${signed.roll}'s paper` : "That paper";
    const said = signed.page ? `${paperSaid}: page ${signed.page} of it may be another child's, so nothing was signed off.` : `${paperSaid}: could not check whose page it is, so nothing was signed off; try again.`;
    const whose = signed.roll && signed.answer ? `&whose=${encodeURIComponent(`${signed.roll}~${signed.answer}`)}` : "";
    redirect(`${assessmentHref(key)}?said=${encodeURIComponent(said)}${whose}`);
  }
  go(key);
}

/** The assessment's name, given through the engine (a row of the one history log, the older names stay); an empty name changes
 *  nothing. Back to where the educator was: the list as it was addressed, or this assessment. */
export async function renameThisAssessment(f: FormData): Promise<void> {
  const me = await requireStaff();
  await mustHold("assessments");
  const key = keyOf(f);
  const name = String(f.get("name") ?? "").trim().slice(0, 120);
  const back = String(f.get("back") ?? "");
  let said: string | undefined;
  if (name) {
    try {
      const res = await engineSend("/assessment/name", { key, name, by: me.email });
      if (!res.ok) said = `The engine refused that (${res.status}). The name was not changed.`;
    } catch (e) {
      if (!(e instanceof EngineDown)) throw e;
      said = "The engine is not answering; the name was not changed.";
    }
  }
  revalidatePath("/children/assessments");
  if (back.startsWith("/children/assessments?") || back === "/children/assessments") {
    const q = new URLSearchParams(back.split("?")[1] ?? "");
    q.delete("said");
    if (said) q.set("said", said.slice(0, 200));
    redirect(q.toString() ? `/children/assessments?${q}` : "/children/assessments");
  }
  go(key, said);
}

/** What the educator says about the papers once printed: the day they were given out, kept by the engine as a row of its own (w2_print/given.py). */
async function say(key: string, go_: () => Promise<Response>): Promise<never> {
  let said = "";
  try {
    const res = await go_();
    if (!res.ok) said = ((await res.json().catch(() => ({}))) as { detail?: string }).detail ?? "the engine would not take it";
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    said = "the engine is not answering; nothing was kept";
  }
  revalidatePath(assessmentHref(key));
  return go(key, said.slice(0, 200) || undefined);
}

/** The day this assessment's papers were given out. Only papers of this assessment's class that the person sees: the engine checks they are papers at all. */
export async function givenOnThis(f: FormData): Promise<void> {
  await mustHold("assessments");
  const key = keyOf(f);
  const me = await deciding("papers");
  const on = String(f.get("on") ?? "");
  const qrs = f.getAll("qr").map(String).filter((q) => /^CS[0-9A-F]{6}$/i.test(q));
  const section = key.split("~")[1] ?? "";
  const rows = qrs.length
    ? await sql<{ qr: string }[]>`
        select si.qr_code as qr from sheet_instance si left join child_now c on c.id = si.child_id
        where si.qr_code = any(${qrs}) and coalesce(si.section, c.section) = ${section} and ${seesSheet(me, sql`si.id`)}`
    : [];
  if (rows.length < qrs.length) redirect("/refused?kind=papers&paper=1");
  await say(key, () => engineSend("/papers/given", { qrs: rows.map((r) => r.qr), on, by: me.email }));
}

/** A child who was away: their paper is held for later, not counted missing (or back again). One paper. */
export async function awayThis(f: FormData): Promise<void> {
  await mustHold("assessments");
  const key = keyOf(f);
  const me = await deciding("papers");
  const qr = String(f.get("qr") ?? "");
  await mustSee(me, "papers", [{ qr }]);
  await say(key, () => engineSend("/papers/absent", { qr, away: f.get("away") === "yes", by: me.email }));
}
