"use server";

// What a person does on /notices (ADR 0193, ADR 0257): count the families a notice would reach, publish it to the Home page, withdraw
// it, and ask AI for a first draft of its title and words. Sending by email and WhatsApp is ../messages/actions.ts (ADR 0243). Each holds the
// right `notices` here (`mustHold`) and again in the database door (`notice_families`, `notice_publish`, `notice_withdraw`). A refusal
// comes back as `?refused=<code>`, a success as `?done=<what>`.
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { engineSendWithin } from "@/lib/engine";
import { mustHold } from "@/lib/rights";

const HERE = "/notices";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const REFUSALS: [RegExp, string][] = [
  [/title of up to 80/, "title"],
  [/words of up to 600/, "words"],
  [/grades the school has/, "grades"],
  [/last day it shows|cannot be before today/, "date"],
  [/already withdrawn/, "gone"],
  [/may write notices/, "right"],
];

async function attempt(call: () => PromiseLike<unknown>): Promise<string | null> {
  try {
    await call();
    return null;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code !== "P0001") throw e;
    return REFUSALS.find(([re]) => re.test(err.message ?? ""))?.[1] ?? "other";
  }
}
const go = (said: Record<string, string>): never => redirect(`${HERE}?${new URLSearchParams(said)}`);

/** How many families a notice for these grades (none = the whole school) would reach: the confirm step's number. */
export async function familiesFor(grades: string[]): Promise<number> {
  await requireStaff();
  await mustHold("notices");
  const [row] = await sql<{ n: number }[]>`select notice_families(${grades.slice(0, 40)}::text[]) as n`;
  return row?.n ?? 0;
}

/** form: title, words, on (a day, optional), until (the Home page's last day, optional), grade (none or several). */
export async function publishNotice(form: FormData): Promise<void> {
  await requireStaff();
  await mustHold("notices");
  const on = String(form.get("on") ?? "");
  const until = String(form.get("until") ?? "");
  const grades = form.getAll("grade").map(String).slice(0, 40);
  const refused = await attempt(
    () =>
      sql`select notice_publish(${String(form.get("title") ?? "")}, ${String(form.get("words") ?? "").replace(/\r\n/g, "\n")}, ${DAY.test(on) ? on : null}::date, ${DAY.test(until) ? until : null}::date, ${grades}::text[])`,
  );
  go(refused ? { refused } : { done: "published" });
}

/** form: id. */
export async function withdrawNotice(form: FormData): Promise<void> {
  await requireStaff();
  await mustHold("notices");
  const id = String(form.get("id") ?? "");
  if (!UUID.test(id)) redirect(HERE);
  const refused = await attempt(() => sql`select notice_withdraw(${id}::uuid)`);
  go(refused ? { refused } : { done: "withdrawn" });
}

export type Drafted = { ok: true; title: string; words: string; heard: string } | { ok: false; said: string };
const AUDIO_MOST = 4 * 1024 * 1024 - 64 * 1024;

/** form: ask (typed words), audio (a recording or an uploaded voice note, optional). The engine hears the recording and the model writes a
 *  title and words; nothing is written or sent. Refusals come back as words (the prompt not yet switched on, no credit, speech down). */
export async function draftWithAI(form: FormData): Promise<Drafted> {
  await requireStaff();
  await mustHold("notices");
  const ask = String(form.get("ask") ?? "").slice(0, 2000);
  const audio = form.get("audio");
  let audio_b64: string | null = null;
  let filename = "";
  if (audio instanceof File && audio.size > 0) {
    if (audio.size > AUDIO_MOST) return { ok: false, said: "That voice note is over 4 MB. Keep it under three minutes." };
    audio_b64 = Buffer.from(await audio.arrayBuffer()).toString("base64");
    filename = audio.name.slice(-80) || "note.webm";
  }
  if (!ask.trim() && !audio_b64) return { ok: false, said: "Say or type what the notice is about." };
  try {
    const r = await engineSendWithin("/desk/notices/draft", { ask, audio_b64, filename }, 90_000);
    const got = (await r.json().catch(() => null)) as { title?: string; words?: string; heard?: string; detail?: unknown } | null;
    if (!r.ok || !got?.title) return { ok: false, said: typeof got?.detail === "string" ? got.detail : "The AI could not answer just now. Write it yourself, or try again later." };
    return { ok: true, title: got.title, words: got.words ?? "", heard: got.heard ?? "" };
  } catch {
    return { ok: false, said: "The engine did not answer. Write it yourself, or try again in a minute." };
  }
}
