import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { needRight, requireRight } from "@/lib/rights";
import { schoolZone } from "@/lib/school-clock";
import { chatPeople, chats, messages, staffNames, type ChatKind, type ChatLine } from "@/lib/work";
import { PhoneCard } from "../phone-card";
import { NewChat } from "./new-chat";
import { ChatPoll } from "./poll";
import type { ChatFile } from "./files";
import { Thread, type Line } from "./thread";

// Work › Chat (ADR 0260, drawing SO-work-chat): staff talk where the work is. Two panes on a wide screen (the list, and the open chat beside
// it, `?t=<thread>`); one on a phone (the list, then the chat with a way back). Chats are made by the console: a class's, an event's, a
// task's, Staff notices; people make direct chats and (leaders) rooms. Any line can become a task. Files (photos, PDFs, Office files, 4 MB each) are kept in the database like the Documents, not in storage.
const KIND: Record<ChatKind, string> = { direct: "Direct", room: "Room", class: "Class", event: "Event", task: "Task", notices: "Staff notices" };
const SHOWS = ["unread", "mentions", "classes", "events"] as const;
type Show = (typeof SHOWS)[number];
const KEEP: Record<Show, (c: ChatLine) => boolean> = {
  unread: (c) => c.unread > 0,
  mentions: (c) => c.mentions_me > 0,
  classes: (c) => c.kind === "class",
  events: (c) => c.kind === "event",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ t?: string; show?: string }> }) {
  await needRight("work");
  const me = await requireStaff();
  const asked = await searchParams;
  const show = (SHOWS as readonly string[]).includes(asked.show ?? "") ? (asked.show as Show) : "";
  const wanted = asked.t && UUID.test(asked.t) ? asked.t : "";

  // opening a chat reads it up to now (before the list is drawn, so its unread count is gone); the database refuses a chat the person may not read
  if (wanted) await sql`select public.chat_read(${wanted}::uuid)`;
  const [all, zone, leader, staff] = await Promise.all([chats(), schoolZone(), requireRight("events"), staffNames()]);
  const open = all.find((c) => c.id === wanted) ?? null;
  const [lines, people] = open
    ? await Promise.all([messages(open.id), open.kind === "event" || open.kind === "task" ? Promise.resolve(staff.map((s) => ({ staff_id: s.id, name: s.name }))) : chatPeople(open.id)])
    : [[], []];

  const today = new Date().toLocaleDateString("en-CA", { timeZone: zone });
  const when = (d: Date, long = false) => {
    const day = d.toLocaleDateString("en-CA", { timeZone: zone });
    const hm = d.toLocaleTimeString("en-IN", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false });
    return day === today ? hm : `${d.toLocaleDateString("en-IN", { timeZone: zone, day: "numeric", month: "short" })}${long ? ` ${hm}` : ""}`;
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
  }));
  const rows = show ? all.filter(KEEP[show]) : all;
  const count = (s: Show) => all.filter(KEEP[s]).length;
  const newest = all.reduce((m, c) => (c.last_at && c.last_at.getTime() > m ? c.last_at.getTime() : m), 0);
  const href = (t: string) => `/work/chat?t=${t}${show ? `&show=${show}` : ""}`;
  const mayPost = !open || open.kind !== "notices" || leader;

  return (
    <Screen
      stage="Work"
      title="Chat"
      purpose="Staff talk kept with the work: your classes, events, tasks and people. Any line can become a task."
      action={<NewChat people={staff.filter((s) => s.id !== me.id)} rooms={leader} show={show} />}
    >
      {open ? null : <PhoneCard />}
      <ChatPoll after={new Date(newest).toISOString()} />
      <FilterBar
        action="/work/chat"
        filters={[]}
        keep={{ t: wanted || undefined }}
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
        <nav aria-label="Chats" className={`min-w-0 ${open ? "max-md:hidden" : ""}`}>
          {rows.length ? (
            <ul className="m-0 grid list-none gap-[var(--space-1)] p-0">
              {rows.map((c) => (
                <li key={c.id}>
                  <Link
                    href={href(c.id)}
                    data-chat={c.id}
                    aria-current={c.id === open?.id ? "true" : undefined}
                    className={`flex min-h-[var(--tap)] min-w-0 flex-col gap-[var(--space-0)] rounded-[var(--radius-control)] p-[var(--space-2)] text-[var(--ink)] no-underline hover:bg-[var(--surface)] ${c.id === open?.id ? "bg-[var(--highlight)]" : "bg-[var(--ground)]"}`}
                  >
                    <span className="flex min-w-0 items-center gap-[var(--space-1)]">
                      <strong className="min-w-0 flex-1 truncate">{c.title}</strong>
                      {c.mentions_me > 0 ? <span title="You were mentioned" aria-label="You were mentioned" className="font-semibold text-[var(--action)]">@</span> : null}
                      {c.unread > 0 ? (
                        <span data-unread={c.unread} aria-label={`${c.unread} unread`} className="rounded-[var(--radius-pill)] bg-[var(--action)] px-[var(--space-1)] text-[length:var(--text-caption)] font-semibold text-[var(--action-ink)]">
                          {c.unread}
                        </span>
                      ) : null}
                      <span className="whitespace-nowrap text-[length:var(--text-caption)] text-[var(--ink-muted)]">{c.last_at ? when(c.last_at) : ""}</span>
                    </span>
                    <span className="flex min-w-0 items-center gap-[var(--space-1)] text-[length:var(--text-secondary)] text-[var(--ink-muted)]">
                      <span className="rounded-[var(--radius-pill)] bg-[var(--surface)] px-[var(--space-1)] text-[length:var(--text-caption)] whitespace-nowrap">{KIND[c.kind]}</span>
                      <span className="min-w-0 truncate">{c.last_line ? `${c.last_by ? `${c.last_by}: ` : ""}${c.last_line}` : "No messages yet"}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState>{all.length ? "No chat matches. Choose All." : "No chats yet. Start one with New chat."}</EmptyState>
          )}
        </nav>

        <section aria-label={open ? `Chat: ${open.title}` : "Open chat"} className={`flex min-w-0 flex-col gap-[var(--space-2)] md:h-[70dvh] max-md:h-[75dvh] ${open ? "" : "max-md:hidden"}`}>
          {open ? (
            <>
              <header className="flex items-center gap-[var(--space-2)]">
                <Link href={show ? `/work/chat?show=${show}` : "/work/chat"} className="inline-flex min-h-[var(--tap)] items-center md:hidden" data-chat-back>
                  ← Chats
                </Link>
                <h2 className="m-0 min-w-0 flex-1 truncate text-[length:var(--text-title-small)]">{open.title}</h2>
                <span className="rounded-[var(--radius-pill)] bg-[var(--surface)] px-[var(--space-1)] text-[length:var(--text-caption)] whitespace-nowrap">{KIND[open.kind]}</span>
              </header>
              <Thread
                key={open.id}
                thread={open.id}
                lines={shown}
                people={people.map((p) => ({ id: p.staff_id, name: p.name })).filter((p) => p.id !== me.id)}
                staff={staff}
                mayPost={mayPost}
                label={`Messages in ${open.title}`}
              />
            </>
          ) : (
            <div className="max-md:hidden">
              <EmptyState>{all.length ? "Choose a chat to read it." : "Nothing here yet. Start a chat with New chat."}</EmptyState>
            </div>
          )}
        </section>
      </div>
    </Screen>
  );
}
