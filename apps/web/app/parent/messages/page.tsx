import Link from "@/components/link";
import { Card } from "@/components/cards";
import { ChatThread, type ChatMessage } from "@/components/chat-thread";
import { ParentFrame } from "@/components/parent-frame";
import { Notice } from "@/components/parts";
import { TicketChip } from "@/components/service-chip";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import { parentPage } from "@/lib/parent-session";
import { schoolZone } from "@/lib/school-clock";
import { parentChats, parentHome, type ParentChat, type SentRequest } from "../data";

// SO-parent-console, /parent/messages (ADR 0191): what the parent said to the school and what the school said back, on WhatsApp
// or on the page, in one list, newest first. The phone is the signed-in parent's own (`parentPage`), never the address's.
// A WhatsApp chat is a card of bubbles (the engine has already left out staff notes); a request sent on the page is a card with
// the school's answer when there is one. Engine down: a calm line, and the page's requests still show.

const when = (at: number | string, zone: string) =>
  new Date(typeof at === "number" ? at * 1000 : at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: zone });

const CHAT_STATE = { waiting: ["waitingOnUs", "Waiting for us"], answered: ["answered", "Answered"], closed: ["notYet", "Closed"] } as const;

type Item = { at: number; key: string; chat?: ParentChat; sent?: SentRequest };

function bubbles(c: ParentChat, zone: string): ChatMessage[] {
  return c.messages.map((m) => ({ kind: m.from === "you" ? "parent" : "school", who: m.from === "you" ? "You" : (m.name ?? "School"), when: when(m.at, zone), text: m.text }));
}

function asked(r: SentRequest, zone: string): ChatMessage[] {
  const out: ChatMessage[] = [{ kind: "parent", who: "You", when: when(r.created_at, zone), text: r.body }];
  if (r.answer) out.push({ kind: "school", who: "The school", when: r.answered_at ? when(r.answered_at, zone) : "", text: r.answer });
  return out;
}

export default async function ParentMessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const me = await parentPage();
  const [chats, { sent }, zone] = await Promise.all([parentChats(me.phone), parentHome(me.id), schoolZone()]);
  const items: Item[] = [
    ...(chats ?? []).map((c) => ({ at: c.updated * 1000, key: `chat-${c.conversation}`, chat: c })),
    ...sent.map((r) => ({ at: new Date(r.answered_at ?? r.created_at).getTime(), key: `sent-${r.id}`, sent: r })),
  ].sort((a, b) => b.at - a.at);

  return (
    <ParentFrame me={me} child={q.child}>
      <h1 className="text-[length:var(--text-title-page)] leading-tight">Messages</h1>
      <p className="text-[var(--ink-muted)]">Everything you sent us, on WhatsApp or here, and our replies.</p>
      <div className="mt-[var(--space-3)]">
        <Button asChild>
          <Link href="/parent/send?kind=concern">
            <Icon name="send" size={16} />
            New message
          </Link>
        </Button>
      </div>
      {chats === null ? <Notice tone="bamboo">Your WhatsApp chats cannot be shown right now. What you sent from this page is below.</Notice> : null}
      {items.length === 0 ? <p className="mt-[var(--space-4)] text-[var(--ink-muted)]">Nothing yet. Write to us here or on WhatsApp and it will show up in this list.</p> : null}
      <ul className="mt-[var(--space-4)] grid max-w-160 gap-[var(--space-3)]">
        {items.map((i) => {
          const chip = i.chat ? CHAT_STATE[i.chat.state] : i.sent?.answer ? CHAT_STATE.answered : null; // a page request is answered on WhatsApp: no chip until `answer` is set
          return (
            <Card as="li" key={i.key}>
              <p className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
                {i.sent ? <TicketChip kind={i.sent.kind} /> : <span className="text-[var(--ink-muted)]">On WhatsApp</span>}
                {chip ? <StatusChip state={chip[0]} words={chip[1]} compact /> : null}
              </p>
              <ChatThread view="parent" label={i.chat ? "WhatsApp chat" : "Sent from this page"} messages={i.chat ? bubbles(i.chat, zone) : asked(i.sent as SentRequest, zone)} />
              {i.chat?.older ? <p className="m-0 mt-[var(--space-2)] text-[length:var(--text-caption)] text-[color:var(--ink-muted)]">Older messages are on WhatsApp</p> : null}
            </Card>
          );
        })}
      </ul>
    </ParentFrame>
  );
}
