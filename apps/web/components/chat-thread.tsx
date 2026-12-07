// ChatThread (docs/frontend/DESIGN.md §0, the kit; drawing SO-class-desk, ADR 0150): one parent's WhatsApp chat as the
// school's desk holds it, oldest first, in bubbles. Four kinds, each a look of its own and a word of its own, never colour
// alone: the parent's message, the school's answer, a note for staff (dashed edge; never shown to the parent, and says so),
// and a form the parent sent from their page. Each bubble has a who + time line above its words. Tokens only (rule 1);
// a page passes the messages and never draws a bubble itself (rule 2).
import type { ReactNode } from "react";

export type ChatKind = "parent" | "school" | "note" | "form";
/** One message. `when` is already said the school's way by the page (e.g. "6 Dec 15:20"); `text` is shown as written,
 *  its line breaks kept. */
export type ChatMessage = { kind: ChatKind; who: string; when: string; text: string };

/** The words before the who line of each kind (`parent` and `school` have none). */
export const CHAT_KIND_WORDS = { note: "Note for staff", form: "From the parent's page" } as const;

/**
 * Renders `<ol data-block="ChatThread" aria-label={label}>` with one `<li data-kind={kind}>` per message, in the order given:
 * - its who line: `<p>` "<CHAT_KIND_WORDS[kind] · ><who> · <when>" (e.g. "Note for staff · Office (Sunita) · 6 Dec 15:02",
 *   "Priya Shah · 6 Dec 15:20");
 * - its words in a `<p>` that keeps line breaks;
 * - a note also carries, as visible text, "Not shown to the parent".
 * The parent's bubbles sit at the start, the school's and the notes at the end; a note's edge is dashed; a form's bubble has
 * the `form` icon (lib/icons.tsx). Colours, sizes, radii and gaps only as tokens (`var(--…)`), never a raw value.
 * No messages → `empty` (default "No messages yet.") in a `<p>`, and no list.
 */
export function ChatThread({ messages, label, empty }: { messages: readonly ChatMessage[]; label: string; empty?: ReactNode }): ReactNode {
  void messages;
  void label;
  void empty;
  throw new Error("not implemented");
}
