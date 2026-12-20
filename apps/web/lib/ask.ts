// The Work assistant (ADR 0264): what the website does with the engine's answer. The engine answers with a child as "Child A" and says which
// child that was (`people`); the name is put back here, for the person who asked, from the logged pii door (`pii.read_child`). Names are
// never kept in `ask_log`, so the leaders' log shows stand-ins only. Pure helpers first, then the reads.
import { sql } from "./db";

export type SourceKind = "lesson" | "task" | "child" | "playbook" | "event";
export type Source = { kind: SourceKind; id: string; day?: string; class_id?: string; roll?: string; label?: string };
export type Link = { href: string; label: string; kind: SourceKind };
export type Answered = { id: string; question: string; via: string; intent: string; sources: Source[]; people: Record<string, string>; answer: string; helpful: boolean | null; created_at: Date };
export type LogLine = { id: string; role_code: string | null; question: string; via: string; intent: string; sources: Source[]; answer: string; model: string | null; cost_inr: string | null; helpful: boolean | null; created_at: Date };

export const KIND_WORDS: Record<SourceKind, string> = { lesson: "Lesson", task: "Task", child: "Child", playbook: "Playbook", event: "Event" };

/** The page of the console a source is, or null when it names none. */
export function hrefOf(s: Source): string | null {
  if (s.kind === "lesson") return s.day ? `/my-day?day=${encodeURIComponent(s.day)}&open=lesson:${encodeURIComponent(s.id)}` : null;
  if (s.kind === "task") return `/work/tasks/${encodeURIComponent(s.id)}`;
  if (s.kind === "playbook") return `/work/playbooks/${encodeURIComponent(s.id)}`;
  if (s.kind === "event") return `/work/events/${encodeURIComponent(s.id)}`;
  return s.class_id && s.roll ? `/children/${encodeURIComponent(s.class_id)}/${encodeURIComponent(s.roll)}` : null;
}

/** A stand-in said back as a name, whole words only. */
export function putBack(text: string, names: Record<string, string>): string {
  let out = text;
  for (const [stand, name] of Object.entries(names)) out = out.replace(new RegExp(`(?<!\\w)${stand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`, "g"), name);
  return out;
}

/** The names of the children an answer was about, by stand-in: one logged read each, only for a child the person may still read about
 *  (their classes today, or the whole school). Any other child, or one that cannot be read, is left as the stand-in. */
export async function namesOf(people: Record<string, string>, email: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const ids = [...new Set(Object.values(people).filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
  if (!ids.length) return out;
  const may = new Set((await sql<{ id: string }[]>`select public.ask_readable_children(${ids}::uuid[])::text as id`).map((r) => r.id));
  for (const [stand, id] of Object.entries(people)) {
    if (!may.has(id.toLowerCase())) continue;
    const [r] = await sql<{ first_name: string | null }[]>`select first_name from pii.read_child(${id}::uuid, ${email})`;
    if (r?.first_name) out[stand] = r.first_name;
  }
  return out;
}

export function linksOf(sources: readonly Source[], names: Record<string, string>): Link[] {
  return sources.flatMap((s) => {
    const href = hrefOf(s);
    return href ? [{ href, kind: s.kind, label: putBack(s.label ?? KIND_WORDS[s.kind], names) }] : [];
  });
}

/** The person's own questions, newest first, names put back. */
export async function history(email: string, limit = 30): Promise<(Answered & { links: Link[] })[]> {
  const rows = await sql<Answered[]>`select * from public.ask_history(${limit}::int)`;
  const out = [];
  for (const r of rows) {
    const names = await namesOf(r.people ?? {}, email);
    out.push({ ...r, question: putBack(r.question, names), answer: putBack(r.answer, names), links: linksOf(r.sources ?? [], names) });
  }
  return out;
}

/** Everyone's questions, for the leaders (right `events`): stand-ins only. */
export async function logLines(limit = 100): Promise<(LogLine & { links: Link[] })[]> {
  const rows = await sql<LogLine[]>`select * from public.ask_log_list(${limit}::int, null)`;
  return rows.map((r) => ({ ...r, links: linksOf(r.sources ?? [], {}) }));
}
