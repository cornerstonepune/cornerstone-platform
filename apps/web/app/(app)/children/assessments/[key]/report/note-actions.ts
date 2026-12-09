"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assessmentHref } from "@/lib/assessment-ui";
import { deciding, mustBeMine } from "@/lib/decides";
import { EngineDown, engineSend } from "@/lib/engine";
import { PARTS, loadNote, noteUrl, type Part } from "@/lib/assessment-note";
import { mustHold } from "@/lib/rights";
import { childSection } from "@/lib/scope";

// What an educator does to the note of one assessment (ADR 0182): types over a part, asks for a part to be said differently,
// approves one note or the class's. Whoever may sign the assessment's papers off may do each; the model is the engine's, never the site's.

const UUID = /^[0-9a-f-]{36}$/;
const KEY = /^(practice|assessment|focus|custom|earlier)~[^~]{0,60}~[^~]{0,20}~.{0,2000}$/;
export type Said = { ok?: true; problems?: string[]; error?: string };

const kindOf = (key: string) => (key.split("~")[0] === "focus" ? "home_papers" : "class_papers");
/** The class check, after the action has asked who is asking (`deciding(kindOf(key))`, in the action's own body). */
async function mine(me: Awaited<ReturnType<typeof deciding>>, key: string, child?: string) {
  await mustHold("assessments");
  await mustBeMine(me, kindOf(key), [child ? await childSection(child) : key.split("~")[1] || null]);
}
function ids(f: FormData) {
  const key = String(f.get("key") ?? "");
  const child = String(f.get("child_id") ?? "");
  const note = String(f.get("note_id") ?? "");
  if (!KEY.test(key) || !UUID.test(child)) redirect("/children/assessments");
  return { key, child, note };
}
const down = (e: unknown) => {
  if (!(e instanceof EngineDown)) throw e;
  return { error: e.message };
};
/** What the engine said when it would not: its problems with the words, or why in a sentence. */
async function refusal(r: Response): Promise<Said> {
  const j = (await r.json().catch(() => null)) as { detail?: string; problems?: string[] } | null;
  if (r.status === 503) return { error: "The writer is not available right now, so nothing was changed. Type the change yourself, or try again in a minute." };
  return { error: typeof j?.detail === "string" ? j.detail : `The engine said no (${r.status}). Nothing was changed.` };
}
const back = (name: string) => {
  const named = name ? new RegExp(`(?<![\\p{L}\\p{N}_])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "giu") : null;
  return (t: string) => (named ? t.replace(named, "[child]") : t).trim();
};

/** The educator's own words for one part, one bullet a line, the child's name turned back into [child]; the engine holds them to the facts. */
export async function editNote(_: Said, f: FormData): Promise<Said> {
  await mustHold("assessments");
  const { key, child, note } = ids(f);
  const part = String(f.get("part") ?? "") as Part;
  if (!PARTS.includes(part) || !UUID.test(note)) return { error: "That part is not on the note." };
  const me = await deciding(kindOf(key));
  await mine(me, key, child);
  const swap = back(String(f.get("name") ?? "").trim());
  const lines = String(f.get(part) ?? "").split("\n").map(swap).filter(Boolean);
  try {
    // the engine takes the whole note: the other parts are as they stand now
    const got = await loadNote(child, key);
    if (typeof got === "string" || !got.note) return { error: typeof got === "string" ? got : "There is no note to change." };
    const r = await engineSend(`${noteUrl(child, key)}/${note}/edit`, { by: me.email, words: { ...got.note.words, [part]: lines } });
    if (!r.ok) return await refusal(r);
    const j = (await r.json()) as { problems: string[] };
    if (j.problems.length) return { problems: j.problems.map((p) => p.replaceAll("[child]", String(f.get("name") ?? "the child"))) };
  } catch (e) {
    return down(e);
  }
  revalidatePath(`${assessmentHref(key)}/report`, "layout");
  return { ok: true };
}

/** One part said differently, as the educator asked; the engine refuses a rewrite that says what the facts do not. */
export async function rewriteNote(_: Said, f: FormData): Promise<Said> {
  await mustHold("assessments");
  const { key, child, note } = ids(f);
  const part = String(f.get("part") ?? "");
  const typed = String(f.get("ask") ?? "").trim();
  if (!PARTS.includes(part as Part) || !UUID.test(note)) return { error: "That part is not on the note." };
  if (!typed) return { error: "Say what should change first." };
  const me = await deciding(kindOf(key));
  await mine(me, key, child);
  // a name typed in the request reaches neither the engine nor the model
  const ask = back(String(f.get("name") ?? "").trim())(typed);
  try {
    const r = await engineSend(`${noteUrl(child, key)}/${note}/rewrite`, { by: me.email, part, ask });
    if (!r.ok) return await refusal(r);
    const j = (await r.json()) as { problems: string[] };
    if (j.problems.length) return { problems: j.problems.map((p) => p.replaceAll("[child]", String(f.get("name") ?? "the child"))) };
  } catch (e) {
    return down(e);
  }
  revalidatePath(`${assessmentHref(key)}/report`, "layout");
  return { ok: true };
}

const land = (key: string, roll: string, q: string) => redirect(`${assessmentHref(key)}/report/${encodeURIComponent(roll)}?${q}`);

/** The note is written from the child's signed-off answers: the engine answers at once and writes after, so the page watches the run. */
export async function writeNote(f: FormData): Promise<void> {
  await mustHold("assessments");
  const { key, child } = ids(f);
  const roll = String(f.get("roll") ?? "");
  const me = await deciding(kindOf(key));
  await mine(me, key, child);
  const r = await engineSend(noteUrl(child, key) as `/child/${string}/assessment/${string}/note`, { by: me.email }).catch(() => null);
  const run = r?.ok ? ((await r.json().catch(() => null)) as { run_id?: string } | null)?.run_id : null;
  revalidatePath(`${assessmentHref(key)}/report`, "layout");
  land(key, roll, run ? `writing=${run}` : `error=${r?.status ?? "down"}`);
}

/** One note approved, in the educator's name. */
export async function approveNote(f: FormData): Promise<void> {
  await mustHold("assessments");
  const { key, child, note } = ids(f);
  const roll = String(f.get("roll") ?? "");
  if (!UUID.test(note)) redirect(`${assessmentHref(key)}/report`);
  const me = await deciding(kindOf(key));
  await mine(me, key, child);
  const r = await engineSend(`${noteUrl(child, key)}/${note}/approve`, { by: me.email }).catch(() => null);
  revalidatePath(`${assessmentHref(key)}/report`, "layout");
  land(key, roll, r?.ok ? "approved=1" : `error=${r?.status ?? "down"}`);
}

const classKey = (f: FormData) => {
  const key = String(f.get("key") ?? "");
  if (!KEY.test(key)) redirect("/children/assessments");
  return key;
};
const classLand = (key: string, q: string) => redirect(`${assessmentHref(key)}/report?${q}`);

/** Every current, unapproved note of the assessment approved in one tap; a note out of date with its answers is written again, never approved. */
export async function approveAll(f: FormData): Promise<void> {
  await mustHold("assessments");
  const key = classKey(f);
  const me = await deciding(kindOf(key));
  await mine(me, key);
  const r = await engineSend(`/assessment/${encodeURIComponent(key)}/notes/approve-all`, { by: me.email }).catch(() => null);
  revalidatePath(`${assessmentHref(key)}/report`, "layout");
  if (!r?.ok) return classLand(key, `error=${r?.status ?? "down"}`);
  classLand(key, `approved=${((await r.json().catch(() => null)) as { approved?: number } | null)?.approved ?? 0}`);
}

/** The notes the class lacks, or whose answers have changed, written one at a time; the page watches the run. */
export async function writeNotes(f: FormData): Promise<void> {
  await mustHold("assessments");
  const key = classKey(f);
  const me = await deciding(kindOf(key));
  await mine(me, key);
  const r = await engineSend(`/assessment/${encodeURIComponent(key)}/notes/write`, { by: me.email }).catch(() => null);
  const run = r?.ok ? ((await r.json().catch(() => null)) as { run_id?: string } | null)?.run_id : null;
  revalidatePath(`${assessmentHref(key)}/report`, "layout");
  classLand(key, run ? `writing=${run}` : `error=${r?.status ?? "down"}`);
}
