// Work (ADR 0260): events, tasks, playbooks and staff chat. The one place the website reads them, always through the database's doors
// (supabase/migrations/20270510090000_work.sql); it never writes a Work table directly. Pages check the right `work` (lib/page-rights.ts:
// the menu line's key), which counts only while the pilot switch `work.on` opens Work to the person (lib/rights.ts).
import { classWords } from "@/lib/ticket-words";
import { sql } from "./db";

export type TaskState = "todo" | "doing" | "waiting" | "done";
export const STATE_WORDS: Record<TaskState, string> = { todo: "To do", doing: "Doing", waiting: "Waiting", done: "Done" };

export type TaskLine = {
  id: string;
  title: string;
  owner_id: string | null;
  owner: string | null;
  asked_by: string;
  asker: string | null;
  due_on: string | null;
  due_time: string | null;
  state: TaskState;
  urgent: boolean;
  event_id: string | null;
  event: string | null;
  days_before: number | null;
  has_how: boolean;
  docs: number;
  must_send: number;
  messages: number;
  source: "person" | "event" | "chat" | "ticket";
  done_at: Date | null;
  updated_at: Date;
};

export type TaskDoc = { document_id: string; need: "must_send" | "reference" | "fill_in"; title?: string };
export type TaskHow = { instructions?: string | null; dos?: string[]; donts?: string[]; playbook?: string; keeper?: string | null };
export type Task = Omit<TaskLine, "has_how" | "docs" | "must_send" | "messages" | "source" | "updated_at" | "days_before"> & {
  how: TaskHow | null;
  docs: TaskDoc[];
  sent_docs: string[];
  done_note: string | null;
  may_run: boolean;
};

export type EventLine = {
  id: string;
  name: string;
  on_date: string;
  state: "planning" | "done" | "cancelled";
  owner_id: string;
  owner: string | null;
  playbook: string | null;
  tasks: number;
  done: number;
  late: number;
  no_owner: number;
  next_title: string | null;
  next_due: string | null;
};

/** A row of On me (ADR 0267), from the school's records: its kind says which record it is, `bucket` when. */
export type OnMeKind = "task" | "lesson" | "cover" | "duty" | "upload" | "notes" | "ticket";
export type OnMeBucket = "late" | "today" | "tomorrow" | "later";
export type OnMeRow = {
  kind: OnMeKind;
  ref: string;
  title: string | null;
  detail: string | null;
  on_date: string | null;
  at_time: string | null;
  urgent: boolean;
  n: number | null;
  bucket: OnMeBucket;
  extra: Record<string, unknown> | null;
};

export type DutyLine = {
  id: string;
  title: string;
  place: string | null;
  weekdays: number[];
  starts_at: string;
  ends_at: string | null;
  staff_id: string;
  person: string | null;
  valid_from: string;
  valid_to: string | null;
  may_edit: boolean;
};

export type PlaybookLine = {
  id: string;
  name: string;
  kind: "event" | "job";
  purpose: string | null;
  keeper_id: string | null;
  keeper: string | null;
  steps: number;
  docs: number;
  used: number;
  last_used: string | null;
  updated_at: Date;
};

export type PlaybookStep = {
  id: string;
  ord: number;
  title: string;
  role_code: string | null;
  role_label: string | null;
  days_before: number;
  instructions: string | null;
  dos: string[];
  donts: string[];
  docs: TaskDoc[];
};

export type PreviewLine = {
  step_id: string | null;
  task_id: string | null;
  title: string;
  role_code: string | null;
  role_label: string | null;
  days_before: number;
  due_on: string;
  owner_id: string | null;
  owner: string | null;
};

export type ChatKind = "direct" | "room" | "class" | "event" | "task" | "notices";
export type ChatLine = {
  id: string;
  kind: ChatKind;
  title: string;
  last_at: Date;
  last_line: string | null;
  last_by: string | null;
  unread: number;
  mentions_me: number;
  school_class_id: string | null;
  event_id: string | null;
  task_id: string | null;
  muted_until: Date | null;
  changed_at: Date | null;
};
export type ChatMessage = {
  id: string;
  author_id: string | null;
  author: string | null;
  kind: "text" | "system";
  body: string;
  files: { file_id: string; name: string; mime: string; size: number; secs?: number }[];
  mentions: string[];
  task_id: string | null;
  task_title: string | null;
  task_state: TaskState | null;
  created_at: Date;
  withdrawn: boolean;
  reply_to: string | null;
  reply_author: string | null;
  reply_body: string | null;
  reply_gone: boolean;
  edited_at: Date | null;
  edit_until: Date | null;
  heard: string | null;
  seen_n: number | null;
  seen_of: number | null;
  may_remove: boolean;
};
export type ChatHit = { message_id: string; thread_id: string; chat: string; author: string | null; created_at: Date; snippet: string; behind: number };

const DATE = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : (d as string | null));
const dated = <T extends Record<string, unknown>>(rows: T[], keys: (keyof T)[]): T[] =>
  rows.map((r) => {
    const o = { ...r };
    for (const k of keys) (o as Record<keyof T, unknown>)[k] = DATE(r[k]);
    return o;
  });

/** Whether Work is open to the signed-in person (the pilot switch and the right `work`). */
export async function workOpen(): Promise<boolean> {
  const [r] = await sql<{ ok: boolean }[]>`select public.work_open() as ok`;
  return !!r?.ok;
}

/** Tasks: 'mine' (On me), 'asked' (what I asked of others), 'event' (one event's), 'all' (every open task; right `events`). */
export async function tasks(scope: "mine" | "asked" | "event" | "all", event: string | null = null): Promise<TaskLine[]> {
  const rows = await sql<TaskLine[]>`select * from public.tasks_list(${scope}, ${event}::uuid)`;
  return dated(rows, ["due_on"]);
}

/** Everything on the person: one door, one round trip (ADR 0267). */
export async function onMe(): Promise<OnMeRow[]> {
  const rows = await sql<OnMeRow[]>`select * from public.on_me()`;
  // a ticket's detail starts with its class label as the desk keeps it ("class-g2-gurukul"): said as people say it
  return dated(rows, ["on_date"]).map((r) => ({ ...r, detail: r.detail?.replace(/^class-[a-z0-9-]+/, classWords) ?? null }));
}

/** The duty rota: every duty still running, by its first weekday and start. */
export async function duties(): Promise<DutyLine[]> {
  return dated(await sql<DutyLine[]>`select * from public.duties_list()`, ["valid_from", "valid_to"]);
}

export async function task(id: string): Promise<Task | null> {
  const [r] = await sql<Task[]>`select * from public.task_get(${id}::uuid)`;
  return r ? dated([r], ["due_on"])[0] : null;
}

export async function events(): Promise<EventLine[]> {
  return dated(await sql<EventLine[]>`select * from public.events_list()`, ["on_date", "next_due"]);
}

export async function playbooks(): Promise<PlaybookLine[]> {
  return dated(await sql<PlaybookLine[]>`select * from public.playbooks_list()`, ["last_used"]);
}

export async function playbookSteps(id: string): Promise<PlaybookStep[]> {
  return sql<PlaybookStep[]>`select * from public.playbook_steps(${id}::uuid)`;
}

/** The tasks a new event would get, from a playbook or last year's event, for a date: the New event dialog's table. */
export async function preview(from: { playbook?: string | null; event?: string | null }, on: string): Promise<PreviewLine[]> {
  const rows = await sql<PreviewLine[]>`select * from public.event_preview(${from.playbook ?? null}::uuid, ${from.event ?? null}::uuid, ${on}::date)`;
  return dated(rows, ["due_on"]);
}

export async function chats(): Promise<ChatLine[]> {
  const rows = await sql<ChatLine[]>`select * from public.chats_list()`;
  return rows.map((c) => (c.kind === "class" ? { ...c, title: classWords(c.title) } : c));
}

/** A thread's messages, newest last; `before` pages back. */
export async function messages(thread: string, before: Date | null = null, limit = 60): Promise<ChatMessage[]> {
  return sql<ChatMessage[]>`select * from public.chat_messages(${thread}::uuid, ${before}, ${limit})`;
}

/** Words and heard words matched across every chat the person reads (the database keeps to who may read each), newest first, at most 50. */
export async function searchChats(q: string): Promise<ChatHit[]> {
  return sql<ChatHit[]>`select * from public.chat_search(${q})`;
}

export async function chatPeople(thread: string): Promise<{ staff_id: string; name: string; is_admin: boolean }[]> {
  return sql`select * from public.chat_people(${thread}::uuid)`;
}

/** Everyone on the staff the person may give work to or mention: id and name, in name order. */
export async function staffNames(): Promise<{ id: string; name: string }[]> {
  return sql<{ id: string; name: string }[]>`select l.id::text, l.name from public.staff_list(${process.env.TENANT_SLUG ?? "cornerstone-pune"}) l order by l.name`;
}

/** The database's refusal, in its own words, as a sentence. */
export const refusal = (e: unknown, otherwise = "That could not be saved.") => {
  const m = e instanceof Error ? e.message.replace(/^[a-z_]+:\s*/, "") : "";
  return m ? m.charAt(0).toUpperCase() + m.slice(1) + (m.endsWith(".") ? "" : ".") : otherwise;
};

/** Late: not done and its day has passed (school's day, the school's time zone). */
export const isLate = (t: Pick<TaskLine, "state" | "due_on">, today: string) => t.state !== "done" && !!t.due_on && t.due_on < today;
