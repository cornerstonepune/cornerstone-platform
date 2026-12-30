import { DAY_MONTH, dashed } from "@/lib/week";
import type { ReactNode } from "react";
import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { CueTile, Face, type CueName } from "@/components/cue";
import Link from "@/components/link";
import { Icon } from "@/lib/icons";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { needRight, requireRight } from "@/lib/rights";
import { schoolZone } from "@/lib/school-clock";
import { chatPeople, chats, messages, searchChats, staffNames, type ChatHit, type ChatKind, type ChatLine } from "@/lib/work";
import { ChatMenu } from "./chat-menu";
import { PhoneCard } from "../phone-card";
import { NewChat } from "./new-chat";
import { ChatPoll } from "./poll";
import type { ChatFile } from "./files";
import { Thread, type Line } from "./thread";

// Work › Chat (ADR 0260, drawing SO-work-chat): staff talk where the work is. Two panes on a wide screen (the list, and the open chat beside
// it, `?t=<thread>`); one on a phone (the list, then the chat with a way back). Chats are made by the console: a class's, an event's, a
// task's, Staff notices; people make direct chats and (leaders) rooms. Any line can become a task. Files (photos, PDFs, Office files, 4 MB each) are kept in the database like the Documents, not in storage.
/** What a chat is about, as its tile; one person's chat wears their initials. */
const CUE: Record<Exclude<ChatKind, "direct">, CueName> = { room: "room", class: "classChat", event: "event", task: "task", notices: "board" };
const Lead = ({ kind, title }: { kind: ChatKind; title: string }) => (kind === "direct" ? <Face name={title} /> : <CueTile cue={CUE[kind]} />);
const SHOWS = ["unread", "mentions", "classes", "events"] as const;
type Show = (typeof SHOWS)[number];
const KEEP: Record<Show, (c: ChatLine) => boolean> = {
  unread: (c) => c.unread > 0,
  mentions: (c) => c.mentions_me > 0,
  classes: (c) => c.kind === "class",
  events: (c) => c.kind === "event",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A search hit's words with the part that matched marked. */
function marked(text: string, q: string): ReactNode {
  const at = text.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="bg-[var(--highlight)] text-[var(--ink)]">{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length)}
    </>
  );
}

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ t?: string; show?: string; q?: string; m?: string; n?: string }> }) {
  await needRight("work");
  const me = await requireStaff();
  const asked = await searchParams;
  const show = (SHOWS as readonly string[]).includes(asked.show ?? "") ? (asked.show as Show) : "";
  const wanted = asked.t && UUID.test(asked.t) ? asked.t : "";
  const q = (asked.q ?? "").trim().slice(0, 80);
  const focus = asked.m && UUID.test(asked.m) ? asked.m : "";
  // how many lines of the open chat are drawn: the newest 60, more when asked (and when a search found an older one)
  const most = Math.min(500, Math.max(60, Math.floor(Number(asked.n)) || 60));

  // opening a chat reads it up to now (before the list is drawn, so its unread count is gone); the database refuses a chat the person may not read
  if (wanted) await sql`select public.chat_read(${wanted}::uuid)`;
  const [all, zone, leader, staff] = await Promise.all([chats(), schoolZone(), requireRight("events"), staffNames()]);
  let hits: ChatHit[] = [];
  let searchSaid = "";
  if (q.length >= 2) hits = await searchChats(q).catch(() => ((searchSaid = "The search did not work. Try again."), []));
  else if (q) searchSaid = "Type at least 2 letters to search.";
  const open = all.find((c) => c.id === wanted) ?? null;
  const [lines, people] = open
    ? await Promise.all([messages(open.id, null, most), open.kind === "event" || open.kind === "task" ? Promise.resolve(staff.map((s) => ({ staff_id: s.id, name: s.name }))) : chatPeople(open.id)])
    : [[], []];

  const today = new Date().toLocaleDateString("en-CA", { timeZone: zone });
  const when = (d: Date, long = false) => {
    const day = d.toLocaleDateString("en-CA", { timeZone: zone });
    const hm = d.toLocaleTimeString("en-IN", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false });
    return day === today ? hm : `${d.toLocaleDateString("en-IN", { timeZone: zone, day: "numeric", month: "short" }).replace(DAY_MONTH, dashed)}${long ? ` ${hm}` : ""}`;
  };
  const shown: Line[] = lines.map((m) => ({
    id: m.id,
    mine: m.author_id === me.id,
    author: m.author ?? "Someone",
    system: m.kind === "system",
    body: m.body,
    when: when(m.created_at, true),
    task: m.kind === "system" ? m.task_id : null,
    withdrawn: m.withdrawn,
    files: (m.files ?? []) as unknown as ChatFile[],
    replyTo: m.reply_to,
    replyAuthor: m.reply_author ?? "",
    replyBody: m.reply_body ?? "",
    replyGone: m.reply_gone,
    edited: !!m.edited_at,
    editUntil: m.edit_until ? m.edit_until.getTime() : null,
    heard: m.heard,
    seenN: m.seen_n,
    seenOf: m.seen_of,
    mayRemove: m.may_remove,
  }));
  const earlier = open && lines.length >= most && most < 500 ? `/work/chat?t=${open.id}${show ? `&show=${show}` : ""}&n=${Math.min(500, most + 60)}` : null;
  const rows = show ? all.filter(KEEP[show]) : all;
  const count = (s: Show) => all.filter(KEEP[s]).length;
  const newest = all.reduce((m, c) => (c.changed_at && c.changed_at.getTime() > m ? c.changed_at.getTime() : m), 0);
  const href = (t: string) => `/work/chat?t=${t}${show ? `&show=${show}` : ""}`;
  const mayPost = !open || open.kind !== "notices" || leader;

  return (
    <Screen
      stage=""
      title="Chat"
      purpose=""
      action={<NewChat people={staff.filter((s) => s.id !== me.id)} rooms={leader} show={show} />}
    >
      {open ? null : <PhoneCard />}
      <ChatPoll after={new Date(newest).toISOString()} />
      <FilterBar
        action="/work/chat"
        unboxed
        filters={[]}
        keep={{ t: wanted || undefined }}
        search={{ name: "q", value: q, placeholder: "Search all chats", label: "Search chats" }}
        segments={{
          name: "show",
          label: "Show",
          all: { value: "", label: "All", count: all.length },
          options: [
            { value: "unread", label: "Unread", count: count("unread") },
            { value: "mentions", label: "Mentions", count: count("mentions") },
            { value: "classes", label: "Classes", count: count("classes") },
            { value: "events", label: "Events", count: count("events") },
          ],
          value: show,
        }}
      />
      <div className="grid min-w-0 gap-[var(--space-3)] md:grid-cols-[22rem_minmax(0,1fr)]" data-chat-panes>
        <nav aria-label="Chats" className={`min-w-0 ${open && !q ? "max-md:hidden" : ""}`}>
          {q ? (
            <section aria-label="Search results" data-results className="grid gap-[var(--space-1)]">
              {searchSaid ? <p role="alert" className="m-0 text-[var(--state-late)]">{searchSaid}</p> : null}
              {!searchSaid && !hits.length ? <EmptyState>{`Nothing found for “${q}” in the chats you read.`}</EmptyState> : null}
              <ul className="m-0 grid grid-cols-1 list-none gap-[var(--space-1)] p-0">
                {hits.map((h) => (
                  <li key={h.message_id}>
                    <Link
                      href={`/work/chat?t=${h.thread_id}&m=${h.message_id}&n=${Math.min(500, Math.max(60, h.behind + 30))}`}
                      data-hit={h.message_id}
                      className="flex min-h-[var(--tap)] min-w-0 flex-col gap-[var(--space-0)] rounded-[var(--radius-control)] bg-[var(--ground)] p-[var(--space-2)] text-[var(--ink)] no-underline hover:bg-[var(--surface)]"
                    >
                      <span className="flex min-w-0 items-center gap-[var(--space-1)]">
                        <strong className="min-w-0 flex-1 truncate">{h.chat}</strong>
                        <span className="whitespace-nowrap text-[length:var(--text-caption)] text-[var(--ink-muted)]">{when(h.created_at, true)}</span>
                      </span>
                      <span className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">{h.author ?? "Someone"}</span>
                      <span className="break-words text-[length:var(--text-secondary)]">{marked(h.snippet, q)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Link href={open ? href(open.id) : show ? `/work/chat?show=${show}` : "/work/chat"} data-clear-search className="inline-flex min-h-[var(--tap)] items-center">
                Back to all chats
              </Link>
            </section>
          ) : rows.length ? (
            <ul className="b-chats">
              {rows.map((c) => (
                <li key={c.id}>
                  <Link href={href(c.id)} data-chat={c.id} data-new={c.unread > 0 && !c.muted_until ? "" : undefined} aria-current={c.id === open?.id ? "true" : undefined}>
                    <Lead kind={c.kind} title={c.title} />
                    <span className="b-chats-t">
                      <strong>{c.title}</strong>
                      <span>{c.last_line ? `${c.last_by && c.kind !== "direct" ? `${c.last_by.split(" ")[0]}: ` : ""}${c.last_line}` : "No messages yet"}</span>
                    </span>
                    <span className="b-chats-e">
                      {c.last_at ? when(c.last_at) : ""}
                      <span>
                        {c.mentions_me > 0 ? <b className="b-count-new" title="You were mentioned" aria-label="You were mentioned">@</b> : null}
                        {c.muted_until ? <i data-muted-mark title="Muted" aria-label="Muted"><Icon name="muted" size={16} /></i> : null}
                        {c.unread > 0 ? (
                          <b className="b-count-new" data-unread={c.unread} data-muted-count={c.muted_until ? "" : undefined} aria-label={`${c.unread} unread${c.muted_until ? ", muted" : ""}`}>
                            {c.unread}
                          </b>
                        ) : null}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState>{all.length ? "No chat matches. Choose All." : "No chats yet. Start one with New chat."}</EmptyState>
          )}
        </nav>

        <section aria-label={open ? `Chat: ${open.title}` : "Open chat"} className={`flex min-w-0 flex-col gap-[var(--space-2)] md:h-[70dvh] max-md:h-[75dvh] ${open && !q ? "" : "max-md:hidden"}`}>
          {open ? (
            <>
              <header className="flex items-center gap-[var(--space-2)]">
                <Link href={show ? `/work/chat?show=${show}` : "/work/chat"} className="inline-flex min-h-[var(--tap)] items-center md:hidden" data-chat-back>
                  ← Chats
                </Link>
                <Lead kind={open.kind} title={open.title} />
                <h2 className="m-0 min-w-0 flex-1 truncate text-[length:var(--text-title-small)]">{open.title}</h2>
                <ChatMenu thread={open.id} muted={!!open.muted_until} until={open.muted_until ? (open.muted_until.getFullYear() > 2100 ? "always" : `until ${when(open.muted_until, true)}`) : ""} />
              </header>
              <Thread
                key={open.id}
                thread={open.id}
                lines={shown}
                people={people.map((p) => ({ id: p.staff_id, name: p.name })).filter((p) => p.id !== me.id)}
                staff={staff}
                mayPost={mayPost}
                label={`Messages in ${open.title}`}
                focus={focus}
                earlier={earlier}
              />
            </>
          ) : all.length ? (
            // with no chat at all the list says so, once
            <div className="max-md:hidden">
              <EmptyState>Choose a chat to read it.</EmptyState>
            </div>
          ) : null}
        </section>
      </div>
    </Screen>
  );
}
