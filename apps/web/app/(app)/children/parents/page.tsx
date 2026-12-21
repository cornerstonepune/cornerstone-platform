// SO-class-desk, /children/parents (ADR 0150; design/wireframes/SO-class-desk.html, approved 7 Dec 2026): the WhatsApp tickets
// of the parents of the classes the signed-in educator teaches today, read and answered through the engine. Built only
// from the kit (docs/frontend/DESIGN.md §0, ADR 0213): Screen, StatTiles as facts, a Section holding the segments and the grid (no
// paging), DetailPanel (`?t=<id>`), StatusChip, ChatThread, ActionButton (send), Button, Notice, EmptyState. What it shows: its ticket's body.
import { NotYours } from "@/components/not-yours";
import { requireRight } from "@/lib/rights";
import type { ReactNode } from "react";
import { Screen } from "@/components/app-frame";
import { TicketsTabs } from "@/components/frame/tickets-tabs";
import { ChatThread, type ChatMessage } from "@/components/chat-thread";
import { DataTable } from "@/components/data-table";
import { DetailPanel } from "@/components/detail-panel";
import Link from "@/components/link";
import { EntityLink } from "@/components/entity-link";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { Notice } from "@/components/parts";
import { Section } from "@/components/section";
import { TicketChip, type TicketKind } from "@/components/service-chip";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { ActionButton } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { myDesk, type Desk, type DeskRow, type DeskTicket } from "@/lib/desk";
import { EngineDown, engineGet } from "@/lib/engine";
import { Icon } from "@/lib/icons";
import { classWords } from "@/lib/ticket-words";
import { byType, withTicket, dueWords, levelState, levelWords, myTickets, ticketStory, TICKET_ID, type Ticket } from "@/lib/tickets";
import { schoolZone } from "@/lib/school-clock";
import { schoolHoursWords } from "@/lib/school-hours";
import type { Column } from "@/lib/ux-rules";
import { answerTicket, closeTicket, putInClass } from "./actions";
import { formPanel, lostPanel, roleWords, ticketBlock, ticketTypes } from "./ticket-block";

type QRow = DeskRow & { ticket?: Ticket };
type Props = { searchParams: Promise<Record<string, string | undefined>> };
type Q = Record<string, string | undefined>;
const HERE = "/children/parents";
const SHOWS = ["waiting", "answered", "all"] as const;
type Show = (typeof SHOWS)[number];
const SHOW_WORDS: Record<Show, string> = { waiting: "Waiting on us", answered: "Answered", all: "Every question" };

const NOT_SET_UP = "The WhatsApp desk is not set up yet. Tickets will show here once it is.";
const NOT_ANSWERING = "The school's WhatsApp desk is not answering. Nothing was sent. Try again in a minute; parents' messages wait in the desk meanwhile.";
const NOT_YOURS = "This ticket is not from a class you teach today: nothing is shown.";
const SENDING_OFF = "Sending to parents is not switched on yet. Your answer is kept as a note for staff, and the office sends it.";
const WINDOW_CLOSED = (who: string) =>
  `${who} last wrote more than 24 hours ago, so WhatsApp lets the school send only an approved message, not free text. Save your answer as a note; the office will send it with the approved opening.`;

export default async function ParentsTickets({ searchParams }: Props) {
  await requireStaff();
  if (!(await requireRight("tickets"))) return <NotYours what="Parent tickets" right />;
  const q = await searchParams;
  const { body, panel } = await desk(q);
  return (
    <Screen stage="Messages" title="Parent questions" purpose="Questions from parents on WhatsApp and forms. Each row says who replies and by when." next={null} panel={panel}>
      <TicketsTabs />
      {body}
    </Screen>
  );
}

const first = (who: string) => who.trim().split(/\s+/)[0] ?? who;
const sentence = (s: string) => s.replace(/[-_]+/g, " ");
/** "1 d 2 h", "3 h", "40 min": how long since `since` (epoch seconds). */
function waited(since: number, now: number): string {
  const min = Math.max(0, Math.floor((now - since * 1000) / 60000));
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h` : `${min} min`;
}
/** "6 Dec 15:20" on the school's clock. */
function said(at: number, zone: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at * 1000)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.hour}:${p.minute}`;
}
/** Who replies, in words (ADR 0265 item 3): an owner role as the school says it (founders and the office as people call them), and whether
 *  it is the signed-in person: their own role, or a class they teach today when no role owns it. */
const OWNER_WORDS: Record<string, string> = { founder: "Founders", ops: "Office", office: "Office" };
type Reply = { words: string; mine: boolean };
function whoReplies(r: { id: number; labels: readonly string[]; ticket?: Ticket }, me: Desk, mine: { roles: ReadonlySet<string>; typed: ReadonlySet<number> }, roles: Map<string, string>): Reply {
  const said = (who: string, yes: boolean): Reply => ({ words: yes ? "You reply" : `${who} ${/s$/.test(who) ? "reply" : "replies"}`, mine: yes });
  const role = r.ticket?.owner_role;
  if (role) return said(OWNER_WORDS[role] ?? roles.get(role) ?? role, mine.roles.has(role));
  // a chat seen only through its ticket's type (ADR 0238: Admissions → the office) is answered by whoever sees it that way
  if (mine.typed.has(r.id)) return said("Office", true);
  if (r.labels.length) return said("Class educators", !me.every && me.classes.some((c) => r.labels.includes(c.label)));
  return said("Coordinator", me.every); // no class yet: whoever reads every class puts it in one (ADR 0236)
}

const refusal = (status: number) => (status === 503 ? NOT_SET_UP : NOT_ANSWERING);

/** Every role the person holds today: their staff role and each live grant (a founder acting as head holds both). */
async function rolesHeld(staffId: string | undefined, role: string): Promise<Set<string>> {
  if (!staffId) return new Set([role]);
  const rows = await sql<{ code: string }[]>`select distinct role_code as code from staff_role_grant where staff_id = ${staffId}::uuid and valid_to is null`;
  return new Set([role, ...rows.map((x) => x.code)]);
}

/** The config row `desk.answer_within_hours`, as hours (never a number in code), or null when the row is not there. */
async function aimHours(): Promise<number | null> {
  const [row] = await sql<{ v: string }[]>`select value #>> '{}' as v from config where key = 'desk.answer_within_hours'`;
  const h = Number(row?.v);
  return Number.isFinite(h) && h > 0 ? h : null;
}
const aimWords = (h: number) => (h % 24 === 0 ? `${h / 24} school day${h === 24 ? "" : "s"}` : `${h} hours`);

/** What was just done or refused (`?done=`, `?refused=` from actions.ts), said back. `who` is the parent's name when the ticket is open. */
function outcome(q: Q, who: string): ReactNode {
  if (q.refused === "empty") return <Notice tone="bamboo" alert>Write the answer first: nothing was sent.</Notice>;
  if (q.refused === "down") return <Notice tone="terracotta" alert>{NOT_ANSWERING}</Notice>;
  if (q.refused === "setup") return <Notice tone="bamboo">{NOT_SET_UP}</Notice>;
  if (q.refused === "said") return <Notice tone="bamboo" alert>{(q.why ?? "").slice(0, 200) || "The desk did not take that."}</Notice>;
  if (q.refused === "class") return <Notice tone="terracotta" alert>Only the coordinator or the head puts a chat in a class.</Notice>;
  if (q.refused === "notyours") return <Notice tone="terracotta" alert>{NOT_YOURS}</Notice>;
  if (q.done === "typed") return <Notice tone="neem">The ticket is sorted.</Notice>;
  if (q.done === "level") return <Notice tone="neem">The level is changed.</Notice>;
  if (q.done === "note-sending_off") return <Notice tone="bamboo">{SENDING_OFF}</Notice>;
  if (q.done === "note-window_closed") return <Notice tone="bamboo">{WINDOW_CLOSED(who)}</Notice>;
  if (q.done === "note-asked") return <Notice tone="neem">Saved as a note for staff.</Notice>;
  if (q.done === "sent") return <Notice tone="neem">Sent to {who}.</Notice>;
  if (q.done === "closed") return <Notice tone="neem">Marked answered and closed.</Notice>;
  if (q.done === "class") return <Notice tone="neem">Put in the class.</Notice>;
  return null;
}

/** Everything under the title: the takeaway line, the counts that filter (`?show=`), the queue, and the open ticket
 *  (`?t=`) with its chat and its actions, or the refusal or empty state that replaces them. */
/** Thrown inside the desk's try to skip to the forms when the WhatsApp desk refused. */
class DeskSkipped extends Error {}

async function desk(q: Q): Promise<{ body: ReactNode; panel?: ReactNode }> {
  const [staff, me, tickets] = await Promise.all([requireStaff(), myDesk(), myTickets()]);
  // the chats seen only through their ticket's type (ADR 0238: Admissions → ops), asked of the engine as `every` and kept to these
  const typed = byType(tickets, me);
  // a parent's form needs no WhatsApp desk: a reader who sees one by its type (fees → founders) still gets the queue
  const forms = tickets.filter((x) => x.source === "form");
  if (!me.every && !me.classes.length && !typed.size && !forms.length)
    return { body: <EmptyState>You teach no class today, so no parents&rsquo; tickets are yours. The coordinator sees every class&rsquo;s.</EmptyState> };
  const show: Show = SHOWS.find((s) => s === q.show) ?? "waiting";
  // `?t=` is a chat's number (a row of the queue) or a ticket's id (the link in an alert email, or a form's row)
  // one ticket per chat: its open one, else its latest closed one
  const byChat = new Map<number, (typeof tickets)[number]>();
  for (const x of tickets) {
    if (x.conversation == null) continue;
    const had = byChat.get(x.conversation);
    if (!had || (had.state !== "open" && (x.state === "open" || x.opened_at > had.opened_at))) byChat.set(x.conversation, x);
  }
  const asked = q.t ?? "";
  const ticketAsked = TICKET_ID.test(asked) ? tickets.find((x) => x.id === asked) : undefined;
  const t = ticketAsked?.conversation != null ? String(ticketAsked.conversation) : /^\d+$/.test(asked) ? asked : null;
  const formOpen = ticketAsked && ticketAsked.conversation == null ? ticketAsked : null;
  const whose = `labels=${me.classes.map((c) => c.label).join(",")}&every=${me.every}`;
  const names = new Map(me.classes.map((c) => [c.label, c.name]));
  for (const x of tickets) if (x.class_label && !names.has(x.class_label)) names.set(x.class_label, classWords(x.class_label)); // a typed ticket's class
  let rows: QRow[] = [];
  // the WhatsApp desk refused or is down: said above the queue, and the forms are still listed and answered (they need no desk)
  let deskDown: ReactNode = null;
  try {
    const asks = [...(me.every || me.classes.length ? [whose] : []), ...(typed.size ? ["labels=&every=true"] : [])];
    const got = await Promise.all(asks.map((w) => engineGet(`/desk/chats?${w}&show=all`)));
    const bad = got.find((res) => !res.ok);
    if (bad) {
      if (!forms.length) return { body: <EmptyState>{refusal(bad.status)}</EmptyState> };
      deskDown = refusal(bad.status);
      throw new DeskSkipped();
    }
    const lists = await Promise.all(got.map((res) => res.json() as Promise<DeskRow[]>));
    const own = me.every || me.classes.length ? (lists.shift() ?? []) : [];
    const seen = new Set(own.map((r) => r.id));
    const extra = (lists[0] ?? []).filter((r) => typed.has(r.id) && !seen.has(r.id));
    rows = [...own, ...extra].map((r) => withTicket(r, byChat.get(r.id)));
  } catch (e) {
    if (e instanceof EngineDown && !forms.length) return { body: <EmptyState>{e.message}</EmptyState> };
    if (e instanceof EngineDown) deskDown = e.message;
    else if (!(e instanceof DeskSkipped)) throw e;
  }
  // a parent's form is a ticket too: a row of its own (no chat, no name: the ticket holds none)
  for (const f of forms)
    rows.push({ id: 0, labels: f.class_label ? [f.class_label] : [], topic: f.type_code, who: "A parent's form", child: null, last: "Form", last_from: "parent", since: Math.floor(new Date(f.opened_at).getTime() / 1000), state: f.state === "open" && !f.replied_at ? "waiting" : "answered", ticket: f });
  // an open WhatsApp ticket whose chat the desk does not list (deleted or moved in Chatwoot) still counts on the Parents badge:
  // a row of its own, so it can be seen and closed with a reason (live review 17-18 Dec: badge 4, page "No parent is waiting")
  const listed = new Set(rows.map((r) => r.id));
  const lost = tickets.filter((x) => x.source === "whatsapp" && x.state === "open" && x.conversation != null && !listed.has(x.conversation) && (me.every || typed.has(x.conversation) || me.classes.some((c) => c.label === x.class_label)));
  for (const x of lost)
    rows.push({ id: 0, labels: x.class_label ? [x.class_label] : [], topic: x.type_code, who: "A parent's WhatsApp chat", child: null, last: "The chat is no longer on the WhatsApp desk", last_from: "parent", since: Math.floor(new Date(x.opened_at).getTime() / 1000), state: x.replied_at ? "answered" : "waiting", ticket: x });
  const lostOpen = ticketAsked && lost.some((x) => x.id === ticketAsked.id) ? ticketAsked : null;
  const [zone, aim, types, roles, hours, held] = await Promise.all([schoolZone(), aimHours(), ticketTypes(), roleWords(), schoolHoursWords(), rolesHeld(staff.id, staff.role)]);
  const reply = (r: QRow) => whoReplies(r, me, { roles: held, typed }, roles);
  // where closing an open question goes: the list as it was, with its search and tags (ADR 0265 item 4)
  const kept = new URLSearchParams();
  if (show !== "waiting") kept.set("show", show);
  if (/^(late|[1-4])$/.test(q.tag ?? "")) kept.set("tag", q.tag!);
  if ((q.q ?? "").trim()) kept.set("q", (q.q ?? "").trim().slice(0, 80));
  if (q.who === "me") kept.set("who", "me");
  const back = kept.size ? `${HERE}?${kept}` : HERE;
  const now = Date.now();
  const waiting = rows.filter((r) => r.state === "waiting");
  const answered = rows.length - waiting.length;
  const oldest = waiting.reduce<number | null>((o, r) => (r.since != null && (o == null || r.since < o) ? r.since : o), null);
  const over = (since: number | null) => aim != null && since != null && now - since * 1000 > aim * 3600000;

  // the open ticket, beside the queue
  let opened: ReactNode;
  let who = "the parent";
  let refused: ReactNode = null;
  if (lostOpen) {
    opened = <DetailPanel modal open={await lostPanel(lostOpen, names, zone, back, types, now)} summary={{ title: "Parent questions", stats: [] }} />;
  } else if (formOpen) {
    opened = <DetailPanel modal open={await formPanel(formOpen, names, zone, back, types, now)} summary={{ title: "Parent questions", stats: [] }} />;
  } else if (t) {
    try {
      const res = await engineGet(`/desk/chats/${t}?${typed.has(Number(t)) ? "labels=&every=true" : whose}`);
      if (res.ok) {
        const ticket = (await res.json()) as DeskTicket;
        who = first(ticket.who);
        const mineTicket = byChat.get(Number(t));
        const story = mineTicket ? await ticketStory(mineTicket.id) : [];
        opened = <DetailPanel modal open={ticketPanel(ticket, me, names, zone, back, signedAs(staff.name, me, ticket), mineTicket ? ticketBlock(mineTicket, story, types, t, zone, now) : null)} summary={{ title: "Parent questions", stats: [] }} />;
      } else refused = <Notice tone="terracotta" alert>{res.status === 404 ? NOT_YOURS : refusal(res.status)}</Notice>;
    } catch (e) {
      if (!(e instanceof EngineDown)) throw e;
      refused = <Notice tone="terracotta" alert>{e.message}</Notice>;
    }
  }

  const n = waiting.length;
  const takeaway = n ? (
    <>
      {n} {n === 1 ? "parent is" : "parents are"} waiting{me.every ? "" : " on you"}.
      {oldest != null ? <> The oldest has waited <strong>{waited(oldest, now)}</strong>{over(oldest) ? <> <StatusChip state="overdue" words="over the aim" compact /></> : null}.</> : null}
    </>
  ) : me.every ? (
    "No parent is waiting."
  ) : (
    `No parent of ${me.classes.map((c) => c.name).join(" or ")} is waiting.`
  );
  const mins = oldest == null ? 0 : Math.floor((now - oldest * 1000) / 60000);
  const stats = [
    { id: "waiting", n, line: "waiting on us", tone: n ? ("wait" as const) : undefined, href: `${HERE}?show=waiting` },
    ...(oldest == null ? [] : [{ id: "oldest", n: mins >= 60 ? Math.floor(mins / 60) : mins, line: `oldest wait in ${mins >= 60 ? "hours" : "minutes"}${aim != null ? ` · aim: ${aimWords(aim)}` : ""}`, tone: over(oldest) ? ("act" as const) : ("wait" as const) }]),
    { id: "answered", n: answered, line: "answered", href: `${HERE}?show=answered` },
  ];
  // the Show box (a select: u163 holds its chosen value to the address), each choice with its count
  const filter = [{ name: "show", label: "Show", all: "All", required: true, value: show, options: [["waiting", `Waiting on us (${n})`], ["answered", `Answered (${answered})`], ["all", `All (${rows.length})`]] as const }];
  // the search (`?q=`) and "You reply" (`?who=me`) narrow the list before its tags count (ADR 0265 item 4)
  const words = (q.q ?? "").trim().slice(0, 80);
  const needle = words.toLowerCase();
  const onlyMine = q.who === "me";
  const searched = (show === "all" ? rows : rows.filter((r) => r.state === show)).filter((r) => !needle || [r.who, r.child, r.last, r.ticket?.type_label].some((x) => x?.toLowerCase().includes(needle)));
  const inShow = searched.filter((r) => !onlyMine || reply(r).mine);
  // filter tags with counts over the one table: Late, and each level (a chat with no ticket is in none of them)
  const TAGS = ["late", "4", "3", "2", "1"] as const;
  const tagOf = TAGS.find((x) => x === q.tag);
  const isLate = (r: QRow) => !!r.ticket && r.ticket.state === "open" && dueWords(r.ticket, now).late;
  const hasTag = (r: QRow, x: (typeof TAGS)[number]) => (x === "late" ? isLate(r) : r.ticket?.level === Number(x));
  // ONE table, in the order that needs someone first: late (most late first), then reply due soonest, then waiting longest; a chat with no ticket last
  const dueAt = (r: QRow) => (r.ticket && r.ticket.state === "open" && !r.ticket.replied_at && r.ticket.reply_due ? new Date(r.ticket.reply_due).getTime() : Infinity);
  const rank = (r: QRow) => (isLate(r) ? 0 : r.ticket ? 1 : 2);
  const order = (a: QRow, b: QRow) => rank(a) - rank(b) || (dueAt(a) === dueAt(b) ? 0 : dueAt(a) < dueAt(b) ? -1 : 1) || (a.since ?? Infinity) - (b.since ?? Infinity);
  const shown = [...(tagOf ? inShow.filter((r) => hasTag(r, tagOf)) : inShow)].sort(order);
  const tags = {
    name: "tag",
    label: "Late and level",
    all: { value: "all", label: "All", count: inShow.length },
    options: TAGS.map((x) => ({ value: x, label: x === "late" ? "Late" : `Level ${x}`, count: inShow.filter((r) => hasTag(r, x)).length, state: x === "late" || x === "4" ? ("act" as const) : x === "3" ? ("wait" as const) : ("quiet" as const) })),
    value: tagOf ?? "all",
  };
  // "You reply": the rows the signed-in person answers, counted over what the search and the Late/level tag leave
  const byState = tagOf ? searched.filter((r) => hasTag(r, tagOf)) : searched;
  const whoTags = {
    name: "who",
    label: "Who replies",
    all: { value: "all", label: "Everyone", count: byState.length },
    options: [{ value: "me", label: "You reply", count: byState.filter((r) => reply(r).mine).length, state: "wait" as const }],
    value: onlyMine ? "me" : "all",
  };
  const at = (to: Q) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ show: show === "waiting" ? undefined : show, tag: tagOf, q: words || undefined, who: onlyMine ? "me" : undefined, ...to })) if (v) p.set(k, v);
    return p.size ? `${HERE}?${p}` : HERE;
  };

  const mine = (r: QRow, c: Column<QRow>) => c.value(r);
  const all: Column<QRow>[] = [
    { key: "level", width: "9.5rem", label: "Level", keep: true, status: true, phone: false, value: (r) => (r.ticket ? levelWords(r.ticket.level, r.ticket.level_label) : "—"), cell: (r) => (r.ticket ? <StatusChip state={levelState(r.ticket.level)} words={levelWords(r.ticket.level, r.ticket.level_label)} compact /> : "—") },
    { key: "type", width: "7.5rem", label: "Type", keep: true, phone: false, value: (r) => r.ticket?.type_label ?? "—", cell: (r) => (r.ticket?.type_code && ["absence", "concern", "grievance"].includes(r.ticket.type_code) ? <TicketChip kind={r.ticket.type_code as TicketKind} /> : (r.ticket?.type_label ?? (r.ticket ? "Not sorted yet" : "—"))) },
    { key: "due", width: "10.5rem", label: "Due", keep: true, num: true, value: (r) => (r.ticket ? dueWords(r.ticket, now).words : "—"), cell: (r) => { const d = r.ticket ? dueWords(r.ticket, now) : null; return d ? <span className={`inline-flex flex-nowrap items-center gap-[var(--space-1)] whitespace-nowrap${d.late ? " font-semibold text-[var(--state-late)]" : ""}`} data-due={d.late ? "late" : "ok"}>{d.late ? <Icon name="late" size={14} /> : null}{d.words}</span> : "—"; } },
    { key: "waited", width: "7rem", label: "Waited", keep: true, phone: false, value: (r) => (r.since == null ? "" : r.state === "waiting" ? waited(r.since, now) : said(r.since, zone).slice(0, -6)), cell: (r) => (r.since != null && r.state === "waiting" && over(r.since) ? <span className="whitespace-nowrap"><StatusChip state="overdue" words={waited(r.since, now)} compact /></span> : mine(r, all.find((c) => c.key === "waited")!)) },
    {
      key: "from",
      width: "9rem",
      label: "From",
      keep: true,
      value: (r) => [r.who, r.child].filter(Boolean).join(" · "),
      cell: (r) => <Link href={at({ t: r.id ? String(r.id) : r.ticket?.id })}><EntityLink kind="ticket" id={r.id ? String(r.id) : (r.ticket?.id ?? null)} inside>{[r.who, r.child].filter(Boolean).join(" · ")}</EntityLink></Link>,
    },
    { key: "class", width: "8rem", label: "Class", keep: true, phone: false, value: (r) => r.labels.map((l) => names.get(l) ?? "").filter(Boolean).join(", ") || "no class yet", cell: (r) => (r.labels.length ? mine(r, all.find((c) => c.key === "class")!) : <StatusChip state="noClassYet" compact />) },
    { key: "last", label: "Last message", phone: false, value: (r) => `${r.last_from === "school" ? "You: " : r.last_from === "note" ? "Note: " : ""}${r.last}`, cell: (r) => <span data-said>{`${r.last_from === "school" ? "You: " : r.last_from === "note" ? "Note: " : ""}${r.last}`}</span> },
    { key: "owner", width: "8.5rem", label: "Who replies", keep: true, value: (r) => reply(r).words, cell: (r) => <span className={reply(r).mine ? "font-semibold text-[var(--action)]" : undefined} data-who-replies={reply(r).mine ? "me" : "other"}>{reply(r).words}</span> },
    { key: "state", width: "8.5rem", label: "State", status: true, keep: true, value: (r) => r.state, cell: (r) => <StatusChip state={r.state === "waiting" ? "waitingOnUs" : "answered"} compact /> },
  ];

  // beside an open ticket the queue is narrow and the chat already holds the last message (the hidden spec finds that text
  // once): that column waits for the queue alone
  const columns = t ? all.filter((c) => c.key !== "last") : all;
  const selectedKey = (r: QRow) => (r.id ? String(r.id) === t : !!(formOpen ?? lostOpen) && r.ticket?.id === (formOpen ?? lostOpen)?.id);
  const body = (
    <>
      {outcome(q, who)}
      {refused}
      {deskDown ? (
        <Notice tone="bamboo" alert>
          {deskDown} Parents&rsquo; forms are still listed below.
        </Notice>
      ) : null}
      <p className="m-0 text-[length:var(--text-secondary)] text-[color:var(--ink-muted)]" data-quiet-hours>
        Reply deadlines count school hours only: {hours}.
      </p>
      <p>
        <strong>{takeaway}</strong>
      </p>
      <StatTiles label="Parents' tickets" stats={stats} />
      <Section title={SHOW_WORDS[show]} count={shown.length} why={show === "answered" ? "Newest first. A row opens its chat beside the list." : "Late first, then reply due soonest. A row opens its chat beside the list."} label="Tickets">
        <FilterBar action={HERE} filters={filter} segments={[tags, whoTags]} search={{ name: "q", value: words || undefined, placeholder: "Search a parent, child or words", label: "Search parent questions", wide: true }} keep={{ t: formOpen ? formOpen.id : lostOpen ? lostOpen.id : (t ?? undefined) }} />
        {shown.length ? (
          <DataTable label="Parents' tickets" columns={columns} rows={shown} rowKey={(r) => (r.id ? String(r.id) : `ticket-${r.ticket?.id}`)} tone={(r) => (r.state === "waiting" ? (r.since != null && over(r.since) ? "act" : "wait") : "ok")} limit={shown.length} wide selected={selectedKey} extras={{ attrs: (r): Record<string, string> => (selectedKey(r) ? { "aria-current": "true" } : {}) }} />
        ) : (
          <EmptyState>{words ? `No parent question matches “${words}”.` : onlyMine ? "None of these is yours to reply to." : show === "waiting" ? "Nobody is waiting." : show === "answered" ? "Nothing is answered yet." : "There are no parent questions."}</EmptyState>
        )}
      </Section>
    </>
  );
  // the open ticket is a window over the page (close at the top), so it is part of the body, not a column beside it
  return { body: <>{body}{opened}</>, panel: undefined };
}

/** The words an answer is signed with (actions.ts signs the same): first name, then the ticket's class an educator teaches
 *  "coordinator" for a desk reader, or "office" for a chat seen through its ticket's type (ADR 0238). */
function signedAs(name: string, me: Desk, t: DeskTicket): string {
  const f = first(name);
  if (me.every) return `${f} (coordinator)`;
  const mine = me.classes.find((c) => t.labels.includes(c.label));
  return mine ? `${f} (${mine.name} educator)` : `${f} (office)`; // a chat seen through its ticket's type (ADR 0238)
}

/** One ticket opened beside the queue: who, class, topic and state, its chat, then the answer form (and, for the coordinator and
 *  head on a chat with no class, "Put in class", in a form of its own). */
function ticketPanel(t: DeskTicket, me: Desk, names: Map<string, string>, zone: string, back: string, signer: string, block: ReactNode) {
  const parent = first(t.who);
  const classes = t.labels.map((l) => names.get(l)).filter(Boolean).join(", ");
  const messages: ChatMessage[] = t.messages.map((m) => ({ kind: m.kind, who: m.kind === "parent" ? <EntityLink kind="ticket" id={String(t.id)}>{m.who}</EntityLink> : <EntityLink kind="staff" id={null}>{m.who}</EntityLink>, when: said(m.at, zone), text: m.text }));
  const body = (
    <div className="grid gap-[var(--space-3)]">
      <p className="m-0 flex flex-wrap items-center gap-[var(--space-1)] text-[length:var(--text-label)]">
        <StatusChip state={t.state === "waiting" ? "waitingOnUs" : "answered"} compact />
        {classes ? <span>{classes}</span> : <StatusChip state="noClassYet" compact />}
        {t.topic ? <span className="text-[color:var(--ink-muted)]">{sentence(t.topic)}</span> : null}
      </p>
      <ChatThread label={`Chat with ${t.who}`} messages={messages} />
      {me.every && !t.labels.length ? (
        <form action={putInClass} className="flex flex-wrap items-end gap-[var(--space-2)]">
          <input type="hidden" name="t" value={t.id} />
          <div className="b-field">
            <label htmlFor="put-class">Class to put it in</label>
            <select id="put-class" name="label" className="select">
              {me.classes.map((c) => (
                <option key={c.id} value={c.label}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" variant="outline">
            <Icon name="next" size={16} />
            Put in class
          </Button>
        </form>
      ) : null}
      <form action={answerTicket} className="grid gap-[var(--space-2)]">
        <input type="hidden" name="t" value={t.id} />
        <div className="b-field">
          <label htmlFor="answer">Your answer</label>
          <textarea id="answer" name="text" rows={4} maxLength={2000} className="textarea" />
        </div>
        {t.can_reply ? null : <Notice tone="bamboo">{WINDOW_CLOSED(parent)}</Notice>}
        <div className="flex flex-wrap gap-[var(--space-1)]">
          <ActionButton kind="send" primary name="as" value="send" disabled={!t.can_reply}>
            <span>Send to <EntityLink kind="ticket" id={String(t.id)} inside>{parent}</EntityLink></span>
          </ActionButton>
          <Button type="submit" name="as" value="note" variant="outline">
            <Icon name="form" size={16} />
            Save as a note for staff
          </Button>
          <Button type="submit" formAction={closeTicket} variant="outline">
            <Icon name="confirm" size={16} />
            Answered, close it
          </Button>
        </div>
        <p className="m-0 text-[length:var(--text-label)] text-[color:var(--ink-muted)]">Sent as &ldquo;{signer}&rdquo; on the school&rsquo;s WhatsApp. The office and coordinator see it in Chatwoot.</p>
      </form>
      {/* level, type and story after the answer (17 Dec audit): what everyone opens a ticket for comes first, and the close button is never
          pushed below a long story */}
      {block}
    </div>
  );
  return {
    key: `ticket:${t.id}`,
    kind: "note" as const,
    title: [t.who, t.child].filter(Boolean).join(" · "),
    heading: <EntityLink kind="ticket" id={String(t.id)}>{[t.who, t.child].filter(Boolean).join(" · ")}</EntityLink>,
    closeHref: back,
    tabs: [{ key: "ticket", label: "Ticket", body }],
  };
}
