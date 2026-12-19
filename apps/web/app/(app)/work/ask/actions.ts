"use server";

// The Work assistant (ADR 0264): a question typed or spoken goes to the engine (`/work/ask`, `/work/ask/voice`) with the person's email as
// `actor`; the engine reads only what they may see, writes the log and answers with a child as "Child A", and the name is put back here.
// Each action checks the right `work` and the pilot switch first; the engine and the database check again.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { engineSendWithin } from "@/lib/engine";
import { linksOf, namesOf, putBack, type Link, type Source } from "@/lib/ask";
import { mustAsk, mustHold } from "@/lib/rights";
import { refusal } from "@/lib/work";

export type Asked = { ok: true; id: string; answer: string; links: Link[]; heard?: string } | { ok: false; said: string };

const AUDIO_MOST = 3 * 1024 * 1024;
const TOLD = "The assistant did not answer. Try again in a minute.";

type Reply = { id?: string; answer?: string; sources?: Source[]; people?: Record<string, string>; heard?: string; detail?: unknown };

async function shown(r: Response, email: string): Promise<Asked> {
  const body = (await r.json().catch(() => null)) as Reply | null;
  if (!r.ok || !body?.id || typeof body.answer !== "string") return { ok: false, said: typeof body?.detail === "string" ? body.detail : TOLD };
  const names = await namesOf(body.people ?? {}, email);
  revalidatePath("/work/ask");
  return { ok: true, id: body.id, answer: putBack(body.answer, names), links: linksOf(body.sources ?? [], names), heard: body.heard };
}

/** A typed question. */
export async function askQuestion(question: string): Promise<Asked> {
  const me = await requireStaff();
  await mustHold("work");
  await mustAsk();
  const text = String(question ?? "").trim();
  if (!text) return { ok: false, said: "Type your question first." };
  try {
    return await shown(await engineSendWithin("/work/ask", { actor: me.email, question: text.slice(0, 600) }, 90_000), me.email);
  } catch {
    return { ok: false, said: "The engine did not answer. Try again in a minute." };
  }
}

/** form: audio (a short recording of the question). The engine hears it and answers; `heard` says what it heard. */
export async function askByVoice(f: FormData): Promise<Asked> {
  const me = await requireStaff();
  await mustHold("work");
  await mustAsk();
  const audio = f.get("audio");
  if (!(audio instanceof File) || audio.size === 0) return { ok: false, said: "I did not get a recording. Try again, or type it." };
  if (audio.size > AUDIO_MOST) return { ok: false, said: "That recording is too long. Ask in under a minute." };
  const audio_b64 = Buffer.from(await audio.arrayBuffer()).toString("base64");
  try {
    return await shown(await engineSendWithin("/work/ask/voice", { actor: me.email, audio_b64, filename: audio.name.slice(-100) || "question.webm" }, 120_000), me.email);
  } catch {
    return { ok: false, said: "The engine did not answer. Try again in a minute." };
  }
}

/** Thumbs on one's own answer: helpful true or false, or null to take it back. */
export async function rateAnswer(id: string, helpful: boolean | null): Promise<{ ok: boolean; said: string }> {
  await requireStaff();
  await mustHold("work");
  await mustAsk();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, said: "That answer was not found." };
  try {
    await sql`select public.ask_feedback(${id}::uuid, ${helpful}::boolean)`;
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
  revalidatePath("/work/ask");
  return { ok: true, said: "Thanks." };
}
