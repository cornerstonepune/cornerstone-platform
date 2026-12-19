"use server";

// One task's changes (ADR 0260): its state, Done (with the must-send documents ticked), who/when/urgent, and a message in its thread.
// Each checks the right `work` first; the database's doors check who may do what again and refuse in words (lib/work.ts `refusal`).
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";
import { refusal } from "@/lib/work";

export type Said = { ok: boolean; said: string };
const UUID = /^[0-9a-f-]{36}$/;
const bad = (id: string) => !UUID.test(id);
const here = (id: string) => revalidatePath(`/work/tasks/${id}`);

export async function setState(id: string, state: string): Promise<Said> {
  await requireStaff();
  await mustHold("work");
  if (bad(id) || !["todo", "doing", "waiting"].includes(state)) return { ok: false, said: "That could not be saved." };
  try {
    await sql`select public.task_set(${id}::uuid, ${sql.json({ state })})`;
    here(id);
    return { ok: true, said: "Saved." };
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
}

export async function markDone(id: string, sent: string[], note: string): Promise<Said> {
  await requireStaff();
  await mustHold("work");
  if (bad(id) || sent.some(bad)) return { ok: false, said: "That could not be saved." };
  try {
    await sql`select public.task_done(${id}::uuid, ${sent}::uuid[], ${note.trim() || null})`;
    here(id);
    return { ok: true, said: "Done." };
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
}

/** Only the fields sent are changed: the owner alone sends the date and time, so the door never sees a field they may not touch. */
export async function editTask(id: string, set: { title?: string; owner_id?: string | null; due_on?: string | null; due_time?: string | null; urgent?: boolean }): Promise<Said> {
  await requireStaff();
  await mustHold("work");
  if (bad(id) || (set.owner_id && bad(set.owner_id))) return { ok: false, said: "That could not be saved." };
  try {
    await sql`select public.task_set(${id}::uuid, ${sql.json(set)})`;
    here(id);
    return { ok: true, said: "Saved." };
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
}

export async function sendMessage(id: string, body: string, key: string): Promise<Said> {
  await requireStaff();
  await mustHold("work");
  if (bad(id)) return { ok: false, said: "That could not be sent." };
  if (!body.trim()) return { ok: false, said: "Write something first." };
  try {
    const [t] = await sql<{ thread: string | null }[]>`select public.chat_for('task', ${id}::uuid) as thread`;
    if (!t?.thread) return { ok: false, said: "That chat was not found." };
    await sql`select public.chat_send(${t.thread}::uuid, ${body.trim()}, '[]'::jsonb, '{}'::uuid[], ${key.slice(0, 80)})`;
    here(id);
    return { ok: true, said: "Sent." };
  } catch (e) {
    return { ok: false, said: refusal(e, "That could not be sent.") };
  }
}
