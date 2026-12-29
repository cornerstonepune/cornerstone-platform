// Parent tickets on the website (ADR 0233): what the school's `my_tickets` and `ticket_story` doors give a page, and the words a
// page says them in. The doors keep to the caller's classes (a ticket is read and changed only through them), so a query here
// carries no check of its own. Never a name, a phone or a parent's words: a ticket has none.
import { sql } from "@/lib/db";
import type { Desk, DeskRow } from "@/lib/desk";
import type { State } from "@/components/status-chip";
import { BELL_ROWS, type Waiting } from "@/lib/ticket-words";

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

export type StoryEvent = { kind: string; actor: string; note: string | null; step: number | null; sent_to: number; level: number | null; at: Date };

/** The tickets the signed-in member of staff may see (open, and resolved in the last 30 days), most overdue first. */
export async function myTickets(): Promise<Ticket[]> {
  return sql<Ticket[]>`select id::text, source, conversation::int, request_id::text, class_label, type_code, type_label, level, level_label, owner_role, state, opened_at, reply_due, replied_at, resolved_at, late from public.my_tickets()`;
}

/** One ticket's story, oldest first; nothing for a ticket the caller may not see. */
export async function ticketStory(ticket: string): Promise<StoryEvent[]> {
  return sql<StoryEvent[]>`select kind, actor, note, step, sent_to, level, at from public.ticket_story(${ticket}::uuid)`;
}

/** What waits on the signed-in person (ADR 0236, lib/ticket-words.ts): read once per page by the layout, never awaited before the
 *  page's first byte. my_tickets lists the late first, then the due soonest. */
export async function myWaiting(): Promise<Waiting> {
  // one pass: the counts over all of it, the first few rows (the function's own order: late and due soonest first)
  const rows = await sql<(Waiting["top"][number] & { n: number; n_late: number })[]>`
    select id::text, level, late, reply_due, class_label, type_label,
           (count(*) over ())::int as n, (count(*) filter (where late) over ())::int as n_late
      from public.my_tickets('open') where replied_at is null limit ${BELL_ROWS}`;
  return { n: rows[0]?.n ?? 0, late: rows[0]?.n_late ?? 0, top: rows.map((r) => ({ id: r.id, level: r.level, late: r.late, reply_due: r.reply_due, class_label: r.class_label, type_label: r.type_label })) };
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
  if (d > 2) return `${d} days`; // hours say nothing once it is days (page check 120: "15 d 5 h late")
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

/** What a member of staff signs a ticket change with, as the desk signs an answer: "Asha (K2 F educator)", "Asha (coordinator)", or
 *  "Asha (office)" for a ticket seen through its type. */
export function signedFor(name: string, desk: Desk, classLabel: string | null): string {
  const first = name.trim().split(/\s+/)[0] ?? name;
  if (desk.every) return `${first} (coordinator)`;
  const mine = desk.classes.find((c) => c.label === classLabel);
  return mine ? `${first} (${mine.name} educator)` : `${first} (office)`; // seen through its type (ADR 0238), not a class
}

/** The chats this person sees only through their ticket's type (ADR 0238: a type's `seen_by` role, Admissions → ops): `my_tickets`
 *  (the database's one rule) lists them open, their classes do not. The engine is asked for these chats as `every`. */
export function byType(tickets: readonly Pick<Ticket, "conversation" | "class_label" | "state">[], desk: Desk): Set<number> {
  if (desk.every) return new Set();
  const mine = new Set(desk.classes.map((c) => c.label));
  // open only: a chat holds one open ticket, so the chat is theirs while that one is; a resolved enquiry never opens a chat whose
  // new ticket (a grievance, say) they may not see
  return new Set(tickets.flatMap((x) => (x.state === "open" && x.conversation != null && !(x.class_label && mine.has(x.class_label)) ? [x.conversation] : [])));
}

const who = (actor: string) => (actor === "engine" ? "the system" : actor);

/** A ticket's story in plain words, newest first, each with its time. `types`: type code → its words. Every line that moves the level says
 *  the level it went to (the story keeps it: `level`). */
export function storyWords(events: readonly StoryEvent[], types: ReadonlyMap<string, string>, source: "whatsapp" | "form"): { at: Date; words: string; off?: boolean }[] {
  const out = [...events].reverse().map((e) => {
    const by = who(e.actor);
    const moved = (verb: string) => `Level ${verb}${e.level ? ` to level ${e.level}` : ""} by ${by}`;
    switch (e.kind) {
      case "opened":
        return { at: e.at, words: `${source === "form" ? "Opened from a form" : "Opened from WhatsApp"}${e.level ? ` at level ${e.level}` : ""}` };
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
        return { at: e.at, words: `Reopened${e.level ? ` at level ${e.level}` : ""}: the parent wrote again` };
      default:
        return { at: e.at, words: e.kind };
    }
  });
  return out;
}

/** "48 min", "2 h", "1 h 05 min", "1 d 3 h", "1 d": a span of minutes for the dashboard (minutes are padded once an hour is shown); "—" for none. */
export function duration(minutes: number | null | undefined): string {
  if (minutes == null) return "—";
  const m = Math.max(0, Math.round(minutes));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const r = m % 60;
  if (d) return h ? `${d} d ${h} h` : `${d} d`;
  if (h) return r ? `${h} h ${String(r).padStart(2, "0")} min` : `${h} h`;
  return `${r} min`;
}

// The dashboard (ADR 0233; design/wireframes/SO-ticket-dashboard.html): `ticket_dashboard` and `ticket_dashboard_totals` keep to the caller's classes,
// like `my_tickets`, so a query here carries no check of its own.
export const GROUPS = ["type", "class", "level", "educator"] as const;
export type Group = (typeof GROUPS)[number];
/** The periods the dashboard offers. The repo holds no terms, so "Term" is the last 90 days. */
export const PERIODS = { "7": { days: 7, words: "7 days" }, "30": { days: 30, words: "30 days" }, term: { days: 90, words: "Term" } } as const;
export type Period = keyof typeof PERIODS;
/** A row at or above this share of missed deadlines is drawn red. */
export const MISSED_RED = 15;

export type DashRow = {
  group_key: string;
  group_label: string;
  tickets: number;
  open_now: number;
  late_now: number;
  median_first_reply_minutes: number | null;
  median_resolve_minutes: number | null;
  missed_pct: number | null;
  reopened: number;
  weekly: number[];
};
export type DashTotals = { tickets: number; open_now: number; late_now: number; median_first_reply_minutes: number | null; missed_pct: number | null };

export async function ticketDashboard(days: number, group: Group): Promise<DashRow[]> {
  return sql<DashRow[]>`select group_key, group_label, tickets, open_now, late_now, median_first_reply_minutes::float8, median_resolve_minutes::float8, missed_pct::float8, reopened, weekly from public.ticket_dashboard(${days}, ${group})`;
}
export async function ticketTotals(days: number): Promise<DashTotals | null> {
  const [row] = await sql<DashTotals[]>`select tickets, open_now, late_now, median_first_reply_minutes::float8, missed_pct::float8 from public.ticket_dashboard_totals(${days})`;
  return row ?? null;
}

/** A chat's row with its ticket. An open ticket with no reply is waiting (ADR 0236: the bell and the Parents badge count
 *  exactly those), even when the chat's last word is the school's, from Chatwoot, so the page never says "No parent is
 *  waiting" under a badge that counts one. Otherwise the desk's own state stands (the parent wrote last, chat not resolved):
 *  an answer kept as a note while sending is off has not reached the parent. */
export function withTicket(r: DeskRow, ticket: Ticket | undefined): DeskRow & { ticket?: Ticket } {
  if (!ticket || ticket.state !== "open" || ticket.replied_at || r.state === "waiting") return { ...r, ticket };
  // the desk timed this chat from the school's last word; the ticket still waits, so it is timed from when it opened
  return { ...r, ticket, state: "waiting", since: Math.floor(new Date(ticket.opened_at).getTime() / 1000) };
}
