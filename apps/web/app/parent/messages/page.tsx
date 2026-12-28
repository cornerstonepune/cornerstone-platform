import { Card } from "@/components/cards";
import { ChatThread, type ChatMessage } from "@/components/chat-thread";
import { ParentCard, ParentFrame, ParentHead } from "@/components/parent-frame";
import { Notice } from "@/components/parts";
import { CUES, CueRow, ticketCue } from "@/components/cue";
import { ParentGo, ParentGos } from "@/components/parent-go";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { partOn } from "@/lib/parent-pages";
import { parentPage } from "@/lib/parent-session";
import { schoolZone } from "@/lib/school-clock";
import { parentChats, parentHome, type ParentChat, type SentRequest } from "../data";

// SO-parent-console, /parent/messages (ADR 0191; one kit, ADR 0213 B4): what the parent said to the school and what the school said back, on WhatsApp
// or on the page, in one list, newest first. The phone is the signed-in parent's own (`parentPage`), never the address's.
// A WhatsApp chat is a card of bubbles (the engine has already left out staff notes); a request sent on the page is a card with
// the school's answer when there is one. Engine down: a calm line, and the page's requests still show.

const when = (at: number | string, zone: string) =>
  new Date(typeof at === "number" ? at * 1000 : at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: zone }).replace("Sept", "Sep");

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
  await partOn("messages");
  const [chats, { sent }, zone] = await Promise.all([parentChats(me.phone), parentHome(me.id), schoolZone()]);
  const items: Item[] = [
    ...(chats ?? []).map((c) => ({ at: c.updated * 1000, key: `chat-${c.conversation}`, chat: c })),
    ...sent.map((r) => ({ at: new Date(r.answered_at ?? r.created_at).getTime(), key: `sent-${r.id}`, sent: r })),
  ].sort((a, b) => b.at - a.at);

  return (
    <ParentFrame me={me} child={q.child} trail={[["Messages"]]}>
      <ParentHead title="Messages" cue="ticket">
        <ActionLink kind="send" href="/parent/send?kind=concern">
          New message
        </ActionLink>
      </ParentHead>
      {chats === null ? <Notice tone="bamboo">Your WhatsApp chats cannot be shown right now. What you sent from this page is below.</Notice> : null}
      {items.length === 0 ? (
        <ParentCard title="Nothing yet" className="max-w-180">
          <ParentGos>
            <ParentGo cue="absence" href="/parent/send?kind=absence">
              A child will be absent
            </ParentGo>
            <ParentGo cue="grievance" href="/parent/send?kind=grievance">
              Raise a grievance
            </ParentGo>
          </ParentGos>
        </ParentCard>
      ) : null}
      <ul className="grid max-w-180 gap-[var(--space-3)]">
        {items.map((i) => {
          const chip = i.chat ? CHAT_STATE[i.chat.state] : i.sent?.answer ? CHAT_STATE.answered : null; // a page request is answered on WhatsApp: no chip until `answer` is set
          return (
            <Card as="li" key={i.key}>
              <div className="mb-[var(--space-2)] flex flex-wrap items-center justify-between gap-[var(--space-2)]">
                {i.sent ? (
                  <CueRow cue={ticketCue(i.sent.type)} title={CUES[ticketCue(i.sent.type)].words}>
                    <span className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">{i.sent.child_first_name ?? "The family"}</span>
                  </CueRow>
                ) : (
                  <CueRow cue="whatsapp" title="On WhatsApp" />
                )}
                {chip ? <StatusChip state={chip[0]} words={chip[1]} compact /> : null}
              </div>
              <ChatThread view="parent" label={i.chat ? "WhatsApp chat" : "Sent from this page"} messages={i.chat ? bubbles(i.chat, zone) : asked(i.sent as SentRequest, zone)} />
              {i.chat?.older ? <p className="m-0 mt-[var(--space-2)] text-[length:var(--text-caption)] text-[color:var(--ink-muted)]">Older messages are on WhatsApp</p> : null}
            </Card>
          );
        })}
      </ul>
    </ParentFrame>
  );
}
