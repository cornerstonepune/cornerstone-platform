"use server";

// On me's quick add (ADR 0260): one line makes a task for someone, by a day. The door `public.task_add` checks who may do it again;
// the right `work` is checked first here, so hiding the box is never the only check.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";
import { refusal } from "@/lib/work";

export type Said = { ok: boolean; said: string };

const UUID = /^[0-9a-f-]{36}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function addTask(_was: Said | null, f: FormData): Promise<Said> {
  await requireStaff();
  await mustHold("today");
  await mustHold("work");
  const title = String(f.get("title") ?? "").trim();
  const owner = String(f.get("owner") ?? "");
  const due = String(f.get("due") ?? "");
  if (!title) return { ok: false, said: "Say what needs doing." };
  if (owner && !UUID.test(owner)) return { ok: false, said: "Choose who it is for." };
  if (due && !DAY.test(due)) return { ok: false, said: "That is not a date." };
  try {
    await sql`select public.task_add(${title}, ${owner || null}::uuid, ${due || null}::date, null::time, null::uuid, false, null::uuid)`;
  } catch (e) {
    return { ok: false, said: refusal(e) };
  }
  revalidatePath("/my-day");
  return { ok: true, said: "Added." };
}

/** Done on a task with no document to send (one with documents opens its page: each must be ticked). The door checks who may. */
export async function doneTask(f: FormData): Promise<void> {
  await requireStaff();
  await mustHold("today");
  await mustHold("work");
  const id = String(f.get("task") ?? "");
  if (!UUID.test(id)) return;
  try {
    await sql`select public.task_done(${id}::uuid, '{}'::uuid[], null)`;
  } catch {
    return; // not yours, or a document must be sent: the list below says what is still there
  }
  revalidatePath("/my-day");
}
