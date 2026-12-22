"use server";

// The 1:1 log's writes (ADR 0277). The right is checked first (Leave's, which every member of staff holds: lib/page-rights.ts); the
// database's doors check again who may hold, sign or tick, and their refusal is shown in their own words.
import { revalidatePath } from "next/cache";
import type { Heard } from "@/components/speak-words";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { engineSendWithin } from "@/lib/engine";
import { hearRecording } from "@/lib/hear";
import { mustHold } from "@/lib/rights";
import { refusal } from "@/lib/work";
import { mayHold } from "./data";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export type Drafted = { ok: true; summary: string; actions: { title: string; who: "them" | "me"; due_on: string | null }[]; unclear: string[] } | { ok: false; said: string };
export type Done = { ok: true; id?: string } | { ok: false; said: string };

/** The words of one piece (under 30 seconds) of the talk: nothing of the sound is kept, here or in the engine. */
export async function hearTalk(f: FormData): Promise<Heard> {
  await mustHold("leave");
  await requireStaff();
  if (!(await mayHold())) return { ok: false, words: "", said: "Only a coordinator, head or founder holds a 1:1." };
  return hearRecording(f);
}

const plus = (today: string, days: number | null) => {
  if (days === null) return null;
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** The AI's draft of the summary and actions from the words (the engine takes every name out first). Nothing is saved. */
export async function draftTalk(withName: string, heldName: string, words: string, today: string): Promise<Drafted> {
  await mustHold("leave");
  await requireStaff();
  if (!(await mayHold())) return { ok: false, said: "Only a coordinator, head or founder holds a 1:1." };
  if (!DAY.test(today)) return { ok: false, said: "Reload the page and try again." };
  try {
    const r = await engineSendWithin("/work/one-to-one/draft", { words: words.slice(0, 60_000), with_name: withName, held_name: heldName }, 120_000);
    const got = (await r.json().catch(() => null)) as { detail?: string; summary?: string; actions?: { title: string; who: string; due_in_days: number | null }[]; unclear?: string[] } | null;
    if (!r.ok || !got?.summary) return { ok: false, said: got?.detail ?? "The summary could not be written just now. Write it yourself." };
    return {
      ok: true,
      summary: got.summary,
      actions: (got.actions ?? []).map((a) => ({ title: a.title, who: a.who === "coordinator" ? "me" : "them", due_on: plus(today, a.due_in_days) })),
      unclear: got.unclear ?? [],
    };
  } catch {
    return { ok: false, said: "The summary could not be written just now. Write it yourself." };
  }
}

/** Sign the 1:1: it is kept as it is, and each action goes on its owner's My jobs. */
export async function signTalk(withStaff: string, words: string, summary: string, actions: { title: string; who: "them" | "me"; due_on: string | null }[]): Promise<Done> {
  await mustHold("leave");
  await requireStaff();
  if (!UUID.test(withStaff)) return { ok: false, said: "Choose who the 1:1 was with." };
  const clean = actions
    .filter((a) => a.title.trim())
    .map((a) => ({ title: a.title.trim().slice(0, 200), who: a.who === "me" ? "me" : "them", due_on: a.due_on && DAY.test(a.due_on) ? a.due_on : null }));
  try {
    const [r] = await sql<{ id: string }[]>`select public.one_to_one_sign(${withStaff}::uuid, ${words.slice(0, 100_000)}, ${summary}, ${sql.json(clean)}::jsonb)::text as id`;
    revalidatePath("/staff/one-to-one");
    return { ok: true, id: r.id };
  } catch (e) {
    return { ok: false, said: refusal(e, "The 1:1 was not saved.") };
  }
}

/** Tick a 1:1 action done, or open it again. */
export async function tickAction(task: string, done: boolean): Promise<Done> {
  await mustHold("leave");
  await requireStaff();
  if (!UUID.test(task)) return { ok: false, said: "That action was not found." };
  try {
    await sql`select public.one_to_one_action_done(${task}::uuid, ${done})`;
    revalidatePath("/staff/one-to-one", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, said: refusal(e, "That was not changed.") };
  }
}
