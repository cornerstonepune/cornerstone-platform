"use server";

// Work › Chat's changes (ADR 0260): send a message, start a direct chat or a room, make a line a task. Each checks the right first (the
// pilot gate too, lib/rights.ts); the database checks again in each door (who may read a thread, who may make a room), and its refusal is
// shown in its own words. The website never writes a Work table: every change is a door.
import { sql } from "@/lib/db";
import { mustHold, requireRight } from "@/lib/rights";
import { refusal } from "@/lib/work";

export type Said = { ok: boolean; said: string };
export type Made = Said & { thread?: string; task?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ids = (xs: string[]) => [...new Set(xs.filter((x) => UUID.test(x)))];

/** One message. `key` is made once per message being written, so a second press of Send (or a retry) is the same message. */
export async function sendMessage(thread: string, body: string, mentions: string[], key: string): Promise<Said> {
  try {
    await mustHold("work");
    if (!UUID.test(thread)) return { ok: false, said: "That chat was not found." };
    const text = body.trim();
    if (!text) return { ok: false, said: "Write something first." };
    if (text.length > 4000) return { ok: false, said: "That message is too long. Keep it under 4000 letters." };
    if (!key || key.length > 80) return { ok: false, said: "That could not be sent. Try again." };
    await sql`select public.chat_send(${thread}::uuid, ${text}, '[]'::jsonb, ${ids(mentions)}::uuid[], ${key})`;
    return { ok: true, said: "Sent." };
  } catch (e) {
    return { ok: false, said: refusal(e, "That could not be sent.") };
  }
}

/** A direct chat with one person (made on first use), to open. */
export async function startDirect(staff: string): Promise<Made> {
  try {
    await mustHold("work");
    if (!UUID.test(staff)) return { ok: false, said: "Choose someone." };
    const [r] = await sql<{ id: string }[]>`select public.chat_direct(${staff}::uuid) as id`;
    return { ok: true, said: "Opened.", thread: r?.id };
  } catch (e) {
    return { ok: false, said: refusal(e, "That chat could not be opened.") };
  }
}

/** A new room (right `events`). */
export async function startRoom(title: string, people: string[]): Promise<Made> {
  try {
    await mustHold("work");
    if (!(await requireRight("events"))) return { ok: false, said: "Only leaders make rooms." };
    const [r] = await sql<{ id: string }[]>`select public.chat_room(null, ${title.trim()}, ${ids(people)}::uuid[], '{}'::uuid[]) as id`;
    return { ok: true, said: "Room made.", thread: r?.id };
  } catch (e) {
    return { ok: false, said: refusal(e, "That room could not be made.") };
  }
}

/** A chat line made into a task: its sender is the one who asked. The thread then carries "Task made: …". */
export async function makeTask(message: string, title: string, owner: string, due: string): Promise<Made> {
  try {
    await mustHold("work");
    if (!UUID.test(message)) return { ok: false, said: "That line was not found." };
    const t = title.trim();
    if (!t) return { ok: false, said: "Say what needs doing." };
    if (owner && !UUID.test(owner)) return { ok: false, said: "Choose who does it." };
    if (due && !DAY.test(due)) return { ok: false, said: "Choose a date." };
    const [r] = await sql<{ id: string }[]>`
      select public.task_add(${t}, ${owner || null}::uuid, ${due || null}::date, null::time, null::uuid, false, ${message}::uuid) as id`;
    return { ok: true, said: "Task made.", task: r?.id };
  } catch (e) {
    return { ok: false, said: refusal(e, "That task could not be made.") };
  }
}
