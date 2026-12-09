// ChatThread (docs/frontend/DESIGN.md §0, the kit; drawing SO-class-desk, ADR 0150): one parent's WhatsApp chat as the
// school's desk holds it, oldest first, in bubbles. Four kinds, each a look of its own and a word of its own, never colour
// alone: the parent's message, the school's answer, a note for staff (dashed edge; never shown to the parent, and says so),
// and a form the parent sent from their page. Each bubble has a who + time line above its words. Tokens only (rule 1);
// a page passes the messages and never draws a bubble itself (rule 2).
import type { ReactNode } from "react";
import { Card } from "@/components/cards";
import { ICON_SIZE, Icon } from "@/lib/icons";

export type ChatKind = "parent" | "school" | "note" | "form";
/** One message. `when` is already said the school's way by the page (e.g. "6 Dec 15:20"); `text` is shown as written,
 *  its line breaks kept. */
export type ChatMessage = { kind: ChatKind; who: ReactNode; when: string; text: string };

/** The words before the who line of each kind (`parent` and `school` have none). */
export const CHAT_KIND_WORDS = { note: "Note for staff", form: "From the parent's page" } as const;

/**
 * Renders `<ol data-block="ChatThread" data-view={view} aria-label={label}>` with one `<li data-kind={kind}>` per message, in the order given:
 * - its who line: `<p>` "<CHAT_KIND_WORDS[kind] · ><who> · <when>" (e.g. "Note for staff · Office (Esha Elder) · 6 Dec 15:02",
 *   "Finn Fox's mother · 6 Dec 15:20");
 * - its words in a `<p>` that keeps line breaks;
 * - a note also carries, as visible text, "Not shown to the parent".
 * The parent's bubbles sit at the start, the school's and the notes at the end; a note's edge is dashed (Card tone `dashed`), the school's bubble is Card tone `quiet`; a form's bubble has
 * the `form` icon (lib/icons.tsx). Colours, sizes, radii and gaps only as tokens (`var(--…)`), never a raw value.
 * `view="parent"` is the parent's own page (ADR 0191): their messages sit at the end in the accent, the school's at the start.
 * No messages → `empty` (default "No messages yet.") in a `<p>`, and no list.
 */
export function ChatThread({ messages, label, empty, view }: { messages: readonly ChatMessage[]; label: string; empty?: ReactNode; view?: "parent" }): ReactNode {
  if (messages.length === 0) return <p data-block="ChatThread" className="text-[color:var(--ink-muted)]">{empty ?? "No messages yet."}</p>;
  return (
    <ol data-block="ChatThread" data-view={view} aria-label={label} className="m-0 flex list-none flex-col gap-[var(--space-2)] p-0">
      {messages.map((m, i) => {
        const words = m.kind === "note" || m.kind === "form" ? `${CHAT_KIND_WORDS[m.kind]} · ` : "";
        const own = view === "parent" && m.kind === "parent";
        const mine = (m.kind === "parent" || m.kind === "form") !== (view === "parent") ? "self-start" : "self-end";
        const tone = m.kind === "note" ? "dashed" : m.kind === "school" || own ? "quiet" : undefined; // `own` is quiet too, so a card it sits in never flattens it
        return (
          <Card as="li" key={i} data-kind={m.kind} tone={tone} compact data-own={own ? "" : undefined} className={`flex flex-col gap-[var(--space-0)] ${view ? "max-w-9/10" : "max-w-full"} ${mine}`}>
            <p className={`m-0 flex items-center gap-[var(--space-0)] text-[length:var(--text-caption)] ${own ? "text-[color:var(--action-ink)]" : "text-[color:var(--ink-muted)]"}`}>
              {m.kind === "form" ? <Icon name="form" size={ICON_SIZE.table} /> : null}
              {words}{m.who} · {m.when}
            </p>
            <p data-said className={`m-0 whitespace-pre-line ${own ? "text-[color:var(--action-ink)]" : "text-[color:var(--ink)]"}`}>{m.text}</p>
            {m.kind === "note" ? <p className="m-0 text-[length:var(--text-caption)] text-[color:var(--ink-muted)]">Not shown to the parent</p> : null}
          </Card>
        );
      })}
    </ol>
  );
}
