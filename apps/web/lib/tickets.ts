// Parent tickets on the website (ADR 0232): what the school's `my_tickets` and `ticket_story` doors give a page, and the words a
// page says them in. The doors keep to the caller's classes (a ticket is read and changed only through them), so a query here
// carries no check of its own. Never a name, a phone or a parent's words: a ticket has none.
import { sql } from "@/lib/db";
import type { Desk } from "@/lib/desk";
import type { State } from "@/components/status-chip";

export type Ticket = {
  id: string;
  source: "whatsapp" | "form";
  conversation: number | null;
  request_id: string | null;
  class_label: string | null;
  type_code: string | null;
  type_label: string | null;
  level: 1 | 2 | 3 | 4;
  level_label: string;
  owner_role: string | null;
  state: "open" | "resolved";
  opened_at: Date;
  reply_due: Date | null;
  replied_at: Date | null;
  resolved_at: Date | null;
  late: boolean;
};

export type StoryEvent = { kind: string; actor: string; note: string | null; step: number | null; sent_to: number; at: Date };

/** The tickets the signed-in member of staff may see (open, and resolved in the last 30 days), most overdue first. */
export async function myTickets(): Promise<Ticket[]> {
  return sql<Ticket[]>`select id::text, source, conversation::int, request_id::text, class_label, type_code, type_label, level, level_label, owner_role, state, opened_at, reply_due, replied_at, resolved_at, late from public.my_tickets()`;
}

/** One ticket's story, oldest first; nothing for a ticket the caller may not see. */
export async function ticketStory(ticket: string): Promise<StoryEvent[]> {
  return sql<StoryEvent[]>`select kind, actor, note, step, sent_to, at from public.ticket_story(${ticket}::uuid)`;
}

export const TICKET_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The level's chip: its state (4 red, 3 amber, 2 and 1 neutral) and the school's words for it ("Level 4 · Urgent"). */
export const levelState = (level: number): State => (level >= 4 ? "level4" : level === 3 ? "level3" : level === 2 ? "level2" : "level1");
export const levelWords = (level: number, label: string) => `Level ${level} · ${label}`;

/** "40 min", "1 h 10 min", "2 h", "1 d 2 h": a span of minutes, in the school's short words. */
export function span(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const r = m % 60;
  if (d) return h ? `${d} d ${h} h` : `${d} d`;
  if (h) return r ? `${h} h ${r} min` : `${h} h`;
  return `${r} min`;
}

/** When a ticket's reply is due, in words, and whether it is late: "in 40 min", "late 1 h 10 min", "being set" (the engine prices a
 *  deadline within a minute of the ticket), "answered" (replied, not yet closed), "—" (closed). */
export function dueWords(t: Pick<Ticket, "state" | "reply_due" | "replied_at">, now: number): { words: string; late: boolean } {
  if (t.state === "resolved") return { words: "—", late: false };
  if (t.replied_at) return { words: "answered", late: false };
  if (!t.reply_due) return { words: "being set", late: false };
  const diff = (new Date(t.reply_due).getTime() - now) / 60000;
  return diff >= 0 ? { words: `in ${span(diff)}`, late: false } : { words: `late ${span(-diff)}`, late: true };
}

/** What a member of staff signs a ticket change with, as the desk signs an answer: "Asha (K2 F educator)" or "Asha (coordinator)". */
export function signedFor(name: string, desk: Desk, classLabel: string | null): string {
  const first = name.trim().split(/\s+/)[0] ?? name;
  if (desk.every) return `${first} (coordinator)`;
  const mine = desk.classes.find((c) => c.label === classLabel) ?? desk.classes[0];
  return `${first} (${mine?.name ?? ""} educator)`;
}

const who = (actor: string) => (actor === "engine" ? "the system" : actor);

/** A ticket's story in plain words, newest first, each with its time. `types`: type code → its words. `now`: the level the ticket has now
 *  (the story does not say what a level moved to, so only the latest move says it). */
export function storyWords(events: readonly StoryEvent[], types: ReadonlyMap<string, string>, level: number, source: "whatsapp" | "form"): { at: Date; words: string; off?: boolean }[] {
  let said = false;
  const out = [...events].reverse().map((e) => {
    const by = who(e.actor);
    const moved = (verb: string) => {
      const to = !said ? ` to level ${level}` : "";
      said = true;
      return `Level ${verb}${to} by ${by}`;
    };
    switch (e.kind) {
      case "opened":
        return { at: e.at, words: source === "form" ? "Opened from a form" : "Opened from WhatsApp" };
      case "parent_wrote":
        return { at: e.at, words: "The parent wrote again" };
      case "typed":
        return { at: e.at, words: `Sorted as ${types.get(e.note ?? "") ?? e.note ?? "a type"} by ${by}` };
      case "level_up":
        return { at: e.at, words: `${moved("raised")}${e.note ? `: ${e.note.replace(/^type (\S+)$/, (_m, c: string) => `the type ${types.get(c) ?? c}`)}` : ""}` };
      case "level_down":
        return { at: e.at, words: `${moved("lowered")}: ${e.note ?? ""}` };
      case "replied":
        return { at: e.at, words: `Answered by ${by}` };
      case "escalated":
        return e.sent_to === 0
          ? { at: e.at, words: e.note ?? "Email alerts are off", off: true }
          : { at: e.at, words: `Email sent to ${e.sent_to} ${e.sent_to === 1 ? "person" : "people"}${e.step ? ` (step ${e.step})` : ""}` };
      case "resolved":
        return { at: e.at, words: `Closed by ${by}` };
      case "reopened":
        return { at: e.at, words: "Reopened: the parent wrote again" };
      default:
        return { at: e.at, words: e.kind };
    }
  });
  return out;
}
