"use server";

// Work › Chat's changes (ADR 0260): send a message, start a direct chat or a room, make a line a task. Each checks the right first (the
// pilot gate too, lib/rights.ts); the database checks again in each door (who may read a thread, who may make a room), and its refusal is
// shown in its own words. The website never writes a Work table: every change is a door.
import { currentStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { engineSendWithin } from "@/lib/engine";
import { mustHold, requireRight } from "@/lib/rights";
import { refusal } from "@/lib/work";
import { hearRecording } from "@/lib/hear";
import type { Heard } from "@/components/speak-words";

export type Said = { ok: boolean; said: string };
export type Made = Said & { thread?: string; task?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ids = (xs: string[]) => [...new Set(xs.filter((x) => UUID.test(x)))];

/** The most one file may be: the site's form takes 4 MB in all (next.config.ts), and the database refuses more. */
const MOST = 4 * 1024 * 1024 - 64 * 1024;
const TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".doc": "application/msword",
  ".xls": "application/vnd.ms-excel",
  // a voice note: what the browser's recorder makes (webm or ogg; Safari: mp4)
  ".webm": "audio/webm",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
};
/** A voice note is five minutes at most (the database refuses more); the recorder stops at four. */
const MOST_SECS = 300;

/** One file put in a chat, kept (unsent) until a message names it. The type is read from the ending, never trusted from the browser. */
export async function attachFile(thread: string, form: FormData): Promise<Said & { file?: string }> {
  try {
    if (!(await currentStaff())) return { ok: false, said: "Sign in again." };
    await mustHold("work");
    if (!UUID.test(thread)) return { ok: false, said: "That chat was not found." };
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, said: "Choose a file." };
    if (file.size > MOST) return { ok: false, said: `${file.name.slice(-60)} is over 4 MB. Choose a smaller one.` };
    const mime = TYPES[(/\.[a-z0-9]+$/i.exec(file.name)?.[0] ?? "").toLowerCase()];
    if (!mime) return { ok: false, said: "Choose a picture, a PDF, or a Word, Excel or PowerPoint file." };
    const body = Buffer.from(await file.arrayBuffer());
    const secs = Math.round(Number(form.get("secs")));
    if (mime.startsWith("audio/") && !(secs >= 1 && secs <= MOST_SECS)) return { ok: false, said: "A voice note can be 5 minutes at most." };
    const [r] = await sql<{ id: string }[]>`
      select public.chat_file_add(${thread}::uuid, ${file.name.slice(-200)}, ${mime}, ${body}, ${mime.startsWith("audio/") ? secs : null}::integer) as id`;
    return { ok: true, said: "Attached.", file: r?.id };
  } catch (e) {
    return { ok: false, said: refusal(e, "That file could not be attached.") };
  }
}

/** One message, with the files already attached (their ids). `key` is made once per message being written, so a second press of Send (or a retry) is the same message. */
export async function sendMessage(thread: string, body: string, mentions: string[], key: string, files: string[] = [], replyTo = ""): Promise<Said & { message?: string }> {
  try {
    if (!(await currentStaff())) return { ok: false, said: "Sign in again." };
    await mustHold("work");
    if (!UUID.test(thread)) return { ok: false, said: "That chat was not found." };
    const text = body.trim();
    const attached = ids(files);
    if (!text && !attached.length) return { ok: false, said: "Write something first." };
    if (text.length > 4000) return { ok: false, said: "That message is too long. Keep it under 4000 letters." };
    if (!key || key.length > 80) return { ok: false, said: "That could not be sent. Try again." };
    if (replyTo && !UUID.test(replyTo)) return { ok: false, said: "That message was not found." };
    const [r] = await sql<{ id: string }[]>`
      select public.chat_send(${thread}::uuid, ${text}, ${sql.json(attached.map((file_id) => ({ file_id })))}::jsonb, ${ids(mentions)}::uuid[], ${key}, ${replyTo || null}::uuid) as id`;
    return { ok: true, said: "Sent.", message: r?.id };
  } catch (e) {
    return { ok: false, said: refusal(e, "That could not be sent.") };
  }
}

/** A direct chat with one person (made on first use), to open. */
export async function startDirect(staff: string): Promise<Made> {
  try {
    if (!(await currentStaff())) return { ok: false, said: "Sign in again." };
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
    if (!(await currentStaff())) return { ok: false, said: "Sign in again." };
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
    if (!(await currentStaff())) return { ok: false, said: "Sign in again." };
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

/** Change the words of one's own message (15 minutes; the database decides and keeps the old words). */
export async function editMessage(message: string, body: string): Promise<Said> {
  try {
    if (!(await currentStaff())) return { ok: false, said: "Sign in again." };
    await mustHold("work");
    if (!UUID.test(message)) return { ok: false, said: "That message was not found." };
    const text = body.trim();
    if (text.length > 4000) return { ok: false, said: "That message is too long. Keep it under 4000 letters." };
    await sql`select public.chat_edit(${message}::uuid, ${text})`;
    return { ok: true, said: "Changed." };
  } catch (e) {
    return { ok: false, said: refusal(e, "That message could not be changed.") };
  }
}

/** Delete a message: its writer's, or in a room or Staff notices a leader's or the room admin's. */
export async function deleteMessage(message: string): Promise<Said> {
  try {
    if (!(await currentStaff())) return { ok: false, said: "Sign in again." };
    await mustHold("work");
    if (!UUID.test(message)) return { ok: false, said: "That message was not found." };
    await sql`select public.chat_withdraw(${message}::uuid)`;
    return { ok: true, said: "Deleted." };
  } catch (e) {
    return { ok: false, said: refusal(e, "That message could not be deleted.") };
  }
}

export type Seen = Said & { people?: { id: string; name: string; seen: boolean; at: string | null }[] };
/** Who has read one of one's own messages. */
export async function seenBy(message: string): Promise<Seen> {
  try {
    if (!(await currentStaff())) return { ok: false, said: "Sign in again." };
    await mustHold("work");
    if (!UUID.test(message)) return { ok: false, said: "That message was not found." };
    const rows = await sql<{ staff_id: string; name: string; seen: boolean; seen_at: Date | null }[]>`select * from public.chat_seen(${message}::uuid)`;
    return { ok: true, said: "", people: rows.map((r) => ({ id: r.staff_id, name: r.name, seen: r.seen, at: r.seen_at ? r.seen_at.toISOString() : null })) };
  } catch (e) {
    return { ok: false, said: refusal(e, "That could not be shown.") };
  }
}

/** Mute a chat for the person: "8h", "1w", "always", or "unmute". */
export async function muteChat(thread: string, how: string): Promise<Said> {
  try {
    if (!(await currentStaff())) return { ok: false, said: "Sign in again." };
    await mustHold("work");
    if (!UUID.test(thread)) return { ok: false, said: "That chat was not found." };
    if (!["8h", "1w", "always", "unmute"].includes(how)) return { ok: false, said: "Choose how long." };
    await sql`select public.chat_mute(${thread}::uuid, ${how})`;
    return { ok: true, said: how === "unmute" ? "Unmuted." : "Muted." };
  } catch (e) {
    return { ok: false, said: refusal(e, "That chat could not be muted.") };
  }
}

/** The words of one's own voice note: the recording goes to the engine (speech to text) and the words are kept with the message. With no
 *  speech-to-text key the engine answers no words, and the note simply has none. A failure is quiet: the note was sent. */
export async function hearVoice(message: string): Promise<Said> {
  try {
    if (!(await currentStaff())) return { ok: false, said: "" };
    await mustHold("work");
    if (!UUID.test(message)) return { ok: false, said: "" };
    const [clip] = await sql<{ name: string; body: Buffer }[]>`select name, body from public.chat_voice(${message}::uuid)`;
    if (!clip) return { ok: true, said: "" };
    const r = await engineSendWithin("/work/chat/hear", { audio_b64: Buffer.from(clip.body).toString("base64"), filename: clip.name }, 60_000);
    const got = (await r.json().catch(() => null)) as { heard?: string } | null;
    if (!r.ok || !got?.heard?.trim()) return { ok: true, said: "" };
    await sql`select public.chat_heard(${message}::uuid, ${got.heard})`;
    return { ok: true, said: "Heard." };
  } catch {
    return { ok: false, said: "" };
  }
}

/** The words of one piece (under 30 seconds) of one's own voice note (ADR 0277): nothing of it is kept here. */
export async function hearPiece(f: FormData): Promise<Heard> {
  if (!(await currentStaff())) return { ok: false, words: "" };
  await mustHold("work");
  return hearRecording(f);
}

/** Keep the words of one's own voice note, heard piece by piece in the browser (the database checks it is one's own and has none yet). */
export async function keepWords(message: string, words: string): Promise<Said> {
  try {
    if (!(await currentStaff())) return { ok: false, said: "" };
    await mustHold("work");
    if (!UUID.test(message) || !words.trim()) return { ok: false, said: "" };
    await sql`select public.chat_heard(${message}::uuid, ${words.trim().slice(0, 4000)})`;
    return { ok: true, said: "Heard." };
  } catch {
    return { ok: false, said: "" };
  }
}
