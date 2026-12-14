// SO-class-desk, /children/parents (ADR 0150; design/wireframes/SO-class-desk.html, approved 7 Dec 2026): the WhatsApp tickets
// of the parents of the classes the signed-in educator teaches today, read and answered through the engine. Built only
// from the kit (docs/frontend/DESIGN.md §0, ADR 0213): Screen, StatTiles as facts, a Section holding the segments and the grid (no
// paging), DetailPanel (`?t=<id>`), StatusChip, ChatThread, ActionButton (send), Button, Notice, EmptyState. What it shows: its ticket's body.
import { NotYours } from "@/components/not-yours";
import { requireRight } from "@/lib/rights";
import type { ReactNode } from "react";
import { Screen } from "@/components/app-frame";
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
import { school } from "@/lib/queries-coordinator";
import { dueWords, levelState, levelWords, myTickets, storyWords, ticketStory, TICKET_ID, type Ticket } from "@/lib/tickets";
import { schoolZone } from "@/lib/school-clock";
import type { Column } from "@/lib/ux-rules";
import { answerTicket, closeTicket, putInClass, setTicketLevel, setTicketType } from "./actions";

type QRow = DeskRow & { ticket?: Ticket };
type Props = { searchParams: Promise<Record<string, string | undefined>> };
type Q = Record<string, string | undefined>;
const HERE = "/children/parents";
const SHOWS = ["waiting", "answered", "all"] as const;
type Show = (typeof SHOWS)[number];
const SHOW_WORDS: Record<Show, string> = { waiting: "Waiting on us", answered: "Answered", all: "Every ticket" };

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
    <Screen stage="Children" title="Parents' tickets" purpose="Parents' WhatsApp messages for the classes you teach today: answer, note for staff, or close." next={null} panel={panel}>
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
const refusal = (status: number) => (status === 503 ? NOT_SET_UP : NOT_ANSWERING);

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
async function desk(q: Q): Promise<{ body: ReactNode; panel?: ReactNode }> {
  const [staff, me] = await Promise.all([requireStaff(), myDesk()]);
  if (!me.every && !me.classes.length)
    return { body: <EmptyState>You teach no class today, so no parents&rsquo; tickets are yours. The coordinator sees every class&rsquo;s.</EmptyState> };
  const show: Show = SHOWS.find((s) => s === q.show) ?? "waiting";
  // `?t=` is a chat's number (a row of the queue) or a ticket's id (the link in an alert email, or a form's row)
  const tickets = await myTickets();
  const byChat = new Map(tickets.filter((x) => x.conversation != null).map((x) => [x.conversation!, x]));
  const asked = q.t ?? "";
  const ticketAsked = TICKET_ID.test(asked) ? tickets.find((x) => x.id === asked) : undefined;
  const t = ticketAsked?.conversation != null ? String(ticketAsked.conversation) : /^\d+$/.test(asked) ? asked : null;
  const formOpen = ticketAsked && ticketAsked.conversation == null ? ticketAsked : null;
  const whose = `labels=${me.classes.map((c) => c.label).join(",")}&every=${me.every}`;
  const names = new Map(me.classes.map((c) => [c.label, c.name]));
  let rows: QRow[];
  try {
    const res = await engineGet(`/desk/chats?${whose}&show=all`);
    if (!res.ok) return { body: <EmptyState>{refusal(res.status)}</EmptyState> };
    rows = ((await res.json()) as DeskRow[]).map((r) => ({ ...r, ticket: byChat.get(r.id) }));
  } catch (e) {
    if (e instanceof EngineDown) return { body: <EmptyState>{e.message}</EmptyState> };
    throw e;
  }
  // a parent's form is a ticket too: a row of its own (no chat, no name: the ticket holds none)
  for (const f of tickets.filter((x) => x.source === "form"))
    rows.push({ id: 0, labels: f.class_label ? [f.class_label] : [], topic: f.type_code, who: "A parent's form", child: null, last: "Form", last_from: "parent", since: Math.floor(new Date(f.opened_at).getTime() / 1000), state: f.state === "open" && !f.replied_at ? "waiting" : "answered", ticket: f });
  const [zone, aim, types, roles] = await Promise.all([schoolZone(), aimHours(), ticketTypes(), roleWords()]);
  const now = Date.now();
  const waiting = rows.filter((r) => r.state === "waiting");
  const answered = rows.length - waiting.length;
  const oldest = waiting.reduce<number | null>((o, r) => (r.since != null && (o == null || r.since < o) ? r.since : o), null);
  const over = (since: number | null) => aim != null && since != null && now - since * 1000 > aim * 3600000;

  // the open ticket, beside the queue
  let opened: ReactNode;
  let who = "the parent";
  let refused: ReactNode = null;
  if (formOpen) {
    opened = <DetailPanel modal open={await formPanel(formOpen, names, zone, show, types, now)} summary={{ title: "Parents' tickets", stats: [] }} />;
  } else if (t) {
    try {
      const res = await engineGet(`/desk/chats/${t}?${whose}`);
      if (res.ok) {
        const ticket = (await res.json()) as DeskTicket;
        who = first(ticket.who);
        const mineTicket = byChat.get(Number(t));
        const story = mineTicket ? await ticketStory(mineTicket.id) : [];
        opened = <DetailPanel modal open={ticketPanel(ticket, me, names, zone, show, signedAs(staff.name, me, ticket), mineTicket ? ticketBlock(mineTicket, story, types, t, zone, now) : null)} summary={{ title: "Parents' tickets", stats: [] }} />;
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
  const inShow = show === "all" ? rows : rows.filter((r) => r.state === show);
  // filter tags with counts over the one table: Late, and each level (a chat with no ticket is in none of them)
  const TAGS = ["late", "4", "3", "2", "1"] as const;
  const tagOf = TAGS.find((x) => x === q.tag);
  const isLate = (r: QRow) => !!r.ticket && r.ticket.state === "open" && dueWords(r.ticket, now).late;
  const hasTag = (r: QRow, x: (typeof TAGS)[number]) => (x === "late" ? isLate(r) : r.ticket?.level === Number(x));
  const shown = tagOf ? inShow.filter((r) => hasTag(r, tagOf)) : inShow;
  const tags = {
    name: "tag",
    label: "Late and level",
    all: { value: "all", label: "All", count: inShow.length },
    options: TAGS.map((x) => ({ value: x, label: x === "late" ? "Late" : `Level ${x}`, count: inShow.filter((r) => hasTag(r, x)).length, state: x === "late" || x === "4" ? ("act" as const) : x === "3" ? ("wait" as const) : ("quiet" as const) })),
    value: tagOf ?? "all",
  };
  const at = (to: Q) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ show: show === "waiting" ? undefined : show, tag: tagOf, ...to })) if (v) p.set(k, v);
    return p.size ? `${HERE}?${p}` : HERE;
  };

  // the queue in one group per class, each longest wait first (the engine's order), so an educator of two classes reads each class's parents together
  const classOf = (r: QRow) => r.labels.map((l) => names.get(l) ?? "").filter(Boolean).join(", ") || "No class yet";
  const mine = (r: QRow, c: Column<QRow>) => c.value(r);
  const owner = (r: QRow) => (r.ticket ? (r.ticket.owner_role ? (roles.get(r.ticket.owner_role) ?? r.ticket.owner_role) : "Class educators") : "—");
  const all: Column<QRow>[] = [
    { key: "level", width: "11rem", label: "Level", keep: true, status: true, value: (r) => (r.ticket ? levelWords(r.ticket.level, r.ticket.level_label) : "—"), cell: (r) => (r.ticket ? <StatusChip state={levelState(r.ticket.level)} words={levelWords(r.ticket.level, r.ticket.level_label)} compact /> : "—") },
    { key: "type", width: "9rem", label: "Type", keep: true, value: (r) => r.ticket?.type_label ?? "—", cell: (r) => (r.ticket?.type_code && ["absence", "concern", "grievance"].includes(r.ticket.type_code) ? <TicketChip kind={r.ticket.type_code as TicketKind} /> : (r.ticket?.type_label ?? (r.ticket ? "Not sorted yet" : "—"))) },
    { key: "due", width: "9rem", label: "Due", keep: true, num: true, value: (r) => (r.ticket ? dueWords(r.ticket, now).words : "—"), cell: (r) => { const d = r.ticket ? dueWords(r.ticket, now) : null; return d ? <span className={d.late ? "whitespace-nowrap font-semibold text-[var(--state-late)]" : "whitespace-nowrap"} data-due={d.late ? "late" : "ok"}>{d.late ? <Icon name="late" size={14} /> : null} {d.words}</span> : "—"; } },
    { key: "waited", width: "6rem", label: "Waited", keep: true, value: (r) => (r.since == null ? "" : r.state === "waiting" ? waited(r.since, now) : said(r.since, zone).slice(0, -6)), cell: (r) => (r.since != null && r.state === "waiting" && over(r.since) ? <StatusChip state="overdue" words={waited(r.since, now)} compact /> : mine(r, all.find((c) => c.key === "waited")!)) },
    {
      key: "from",
      label: "From",
      keep: true,
      value: (r) => [r.who, r.child].filter(Boolean).join(" · "),
      cell: (r) => <Link href={at({ t: r.id ? String(r.id) : r.ticket?.id })}><EntityLink kind="ticket" id={r.id ? String(r.id) : (r.ticket?.id ?? null)} inside>{[r.who, r.child].filter(Boolean).join(" · ")}</EntityLink></Link>,
    },
    { key: "class", width: "9rem", label: "Class", keep: true, value: (r) => r.labels.map((l) => names.get(l) ?? "").filter(Boolean).join(", ") || "no class yet", cell: (r) => (r.labels.length ? mine(r, all.find((c) => c.key === "class")!) : <StatusChip state="noClassYet" compact />) },
    { key: "last", label: "Last message", value: (r) => `${r.last_from === "school" ? "You: " : r.last_from === "note" ? "Note: " : ""}${r.last}`, cell: (r) => <span data-said>{`${r.last_from === "school" ? "You: " : r.last_from === "note" ? "Note: " : ""}${r.last}`}</span> },
    { key: "owner", width: "10rem", label: "Owner", keep: true, value: owner },
    { key: "state", width: "9rem", label: "State", status: true, keep: true, value: (r) => r.state, cell: (r) => <StatusChip state={r.state === "waiting" ? "waitingOnUs" : "answered"} compact /> },
  ];

  // beside an open ticket the queue is narrow and the chat already holds the last message (the hidden spec finds that text
  // once): that column waits for the queue alone
  const columns = t ? all.filter((c) => c.key !== "last") : all;
  const selectedKey = (r: QRow) => (r.id ? String(r.id) === t : !!formOpen && r.ticket?.id === formOpen.id);
  const body = (
    <>
      {outcome(q, who)}
      {refused}
      <p>
        <strong>{takeaway}</strong>
      </p>
      <StatTiles label="Parents' tickets" stats={stats} />
      <Section title={SHOW_WORDS[show]} count={shown.length} why={show === "answered" ? "Newest first. A row opens its chat beside the list." : "Longest wait first. A row opens its chat beside the list."} label="Tickets">
        <FilterBar action={HERE} filters={filter} segments={tags} keep={{ t: formOpen ? formOpen.id : (t ?? undefined) }} />
        {shown.length ? (
          <DataTable label="Parents' tickets" columns={columns} rows={shown} rowKey={(r) => (r.id ? String(r.id) : `form-${r.ticket?.id}`)} tone={(r) => (r.state === "waiting" ? (r.since != null && over(r.since) ? "act" : "wait") : "ok")} more={{ by: (r) => classOf(r) }} counted limit={shown.length} selected={selectedKey} extras={{ attrs: (r): Record<string, string> => (selectedKey(r) ? { "aria-current": "true" } : {}) }} />
        ) : (
          <EmptyState>{show === "waiting" ? "Nobody is waiting." : show === "answered" ? "Nothing is answered yet." : "There are no tickets."}</EmptyState>
        )}
      </Section>
    </>
  );
  // the open ticket is a window over the page (close at the top), so it is part of the body, not a column beside it
  return { body: <>{body}{opened}</>, panel: undefined };
}

/** The words an answer is signed with (actions.ts signs the same): first name, then the ticket's class an educator teaches
 *  (the first of theirs if the ticket has none of theirs), or "coordinator" for a desk reader. */
function signedAs(name: string, me: Desk, t: DeskTicket): string {
  const f = first(name);
  if (me.every) return `${f} (coordinator)`;
  const mine = me.classes.find((c) => t.labels.includes(c.label)) ?? me.classes[0];
  return `${f} (${mine?.name ?? ""} educator)`;
}

/** One ticket opened beside the queue: who, class, topic and state, its chat, then the answer form (and, for the coordinator and
 *  head on a chat with no class, "Put in class", in a form of its own). */
function ticketPanel(t: DeskTicket, me: Desk, names: Map<string, string>, zone: string, show: Show, signer: string, block: ReactNode) {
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
      {block}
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
    </div>
  );
  return {
    key: `ticket:${t.id}`,
    kind: "note" as const,
    title: [t.who, t.child].filter(Boolean).join(" · "),
    heading: <EntityLink kind="ticket" id={String(t.id)}>{[t.who, t.child].filter(Boolean).join(" · ")}</EntityLink>,
    closeHref: show === "waiting" ? HERE : `${HERE}?show=${show}`,
    tabs: [{ key: "ticket", label: "Ticket", body }],
  };
}

type TType = { code: string; group_label: string; label: string };
/** The active ticket types in the school's order (Setup › Tickets), for the Type choice and the story's words. */
async function ticketTypes(): Promise<TType[]> {
  return sql<TType[]>`select code, group_label, label from ticket_type where tenant_id = ${school()} and active order by ord, code`;
}
/** role code → the school's words ("head" → "Head"), for the Owner column. */
async function roleWords(): Promise<Map<string, string>> {
  const rows = await sql<{ code: string; label: string }[]>`select code, label from role where tenant_id = ${school()}`;
  return new Map(rows.map((r) => [r.code, r.label]));
}

const when = (at: Date, zone: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return `${p.day}-${p.month}-${p.year} ${p.hour}:${p.minute}`;
};

/** A ticket's level, deadline, type and level controls and its story, newest first (the part of the open ticket the school's levels give it).
 *  `back`: where the forms return to (`?t=`). Lowering a level asks its reason; the database refuses without one. */
function ticketBlock(tk: Ticket, story: Awaited<ReturnType<typeof ticketStory>>, types: TType[], back: string, zone: string, now: number): ReactNode {
  const due = dueWords(tk, now);
  const typeNames = new Map(types.map((x) => [x.code, x.label]));
  const lines = storyWords(story, typeNames, tk.level, tk.source);
  const groups = [...new Set(types.map((x) => x.group_label))];
  const open = tk.state === "open";
  const field = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
  return (
    <section aria-label="This ticket" data-ticket={tk.id} className="grid gap-[var(--space-2)]">
      <p className="m-0 flex flex-wrap items-center gap-[var(--space-1)] text-[length:var(--text-label)]">
        <StatusChip state={levelState(tk.level)} words={levelWords(tk.level, tk.level_label)} compact />
        <span className={due.late ? "whitespace-nowrap font-semibold text-[var(--state-late)]" : "whitespace-nowrap"}>{open ? `Due: ${due.words}` : "Closed"}</span>
        <span className="text-[color:var(--ink-muted)]">Opened {when(tk.opened_at, zone)}</span>
      </p>
      {open ? (
        <>
          <form action={setTicketType} className="flex flex-wrap items-end gap-[var(--space-2)]">
            <input type="hidden" name="t" value={back} />
            <input type="hidden" name="ticket" value={tk.id} />
            <div className="b-field">
              <label htmlFor="ticket-type">Type</label>
              <select id="ticket-type" name="type" className="select" defaultValue={tk.type_code ?? ""}>
                {tk.type_code ? null : <option value="">Not sorted yet</option>}
                {groups.map((g) => (
                  <optgroup key={g} label={g}>
                    {types.filter((x) => x.group_label === g).map((x) => (
                      <option key={x.code} value={x.code}>
                        {x.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <Button type="submit" variant="outline">
              <Icon name="confirm" size={16} />
              Set the type
            </Button>
          </form>
          <div className="flex flex-wrap items-end gap-[var(--space-2)]">
            <form action={setTicketLevel}>
              <input type="hidden" name="t" value={back} />
              <input type="hidden" name="ticket" value={tk.id} />
              <input type="hidden" name="level" value={Math.min(4, tk.level + 1)} />
              <Button type="submit" variant="outline" disabled={tk.level >= 4}>
                <Icon name="rise" size={16} />
                Level up
              </Button>
            </form>
            <form action={setTicketLevel} className="flex flex-wrap items-end gap-[var(--space-2)]">
              <input type="hidden" name="t" value={back} />
              <input type="hidden" name="ticket" value={tk.id} />
              <input type="hidden" name="level" value={Math.max(1, tk.level - 1)} />
              <div className="b-field">
                <label htmlFor="level-why">Why the level goes down</label>
                <input id="level-why" name="note" maxLength={300} className={field} />
              </div>
              <Button type="submit" variant="outline" disabled={tk.level <= 1}>
                <Icon name="fall" size={16} />
                Level down
              </Button>
            </form>
          </div>
        </>
      ) : null}
      <h3 className="m-0 text-[length:var(--text-title-small)] font-semibold">Story</h3>
      <ol className="m-0 grid list-none gap-[var(--space-1)] p-0" data-story>
        {lines.map((l, i) => (
          <li key={i} className="flex flex-wrap gap-x-[var(--space-3)] text-[length:var(--text-label)]">
            <time className="num whitespace-nowrap text-[color:var(--ink-muted)]">{when(l.at, zone)}</time>
            <span className={l.off ? "text-[var(--state-late)]" : undefined}>{l.words}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A parent's form, opened: it has no chat to answer here, so its level, type and story (the office answers a form from the requests). */
async function formPanel(tk: Ticket, names: Map<string, string>, zone: string, show: Show, types: TType[], now: number) {
  const story = await ticketStory(tk.id);
  const klass = tk.class_label ? (names.get(tk.class_label) ?? "") : "";
  return {
    key: `ticket:${tk.id}`,
    kind: "note" as const,
    title: `A parent's form${tk.type_label ? ` · ${tk.type_label}` : ""}`,
    closeHref: show === "waiting" ? HERE : `${HERE}?show=${show}`,
    tabs: [
      {
        key: "ticket",
        label: "Ticket",
        body: (
          <div className="grid gap-[var(--space-3)]">
            <p className="m-0 text-[length:var(--text-label)] text-[color:var(--ink-muted)]">{klass ? `${klass} · ` : ""}A form the parent filled in on their page. Answer it from Requests; the ticket closes when it is answered.</p>
            {ticketBlock(tk, story, types, tk.id, zone, now)}
          </div>
        ),
      },
    ],
  };
}
