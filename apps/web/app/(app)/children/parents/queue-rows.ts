// The rows of Parent questions' queue (ADR 0233, 0236, 0273): the WhatsApp chats the engine's desk lists for this reader, each with its
// ticket, then a row for every parent's form. A form needs no desk, so when the desk refuses or is down the forms are still listed and
// `down` says why the chats are not (the page shows it above the queue, or alone when there is no form).
import type { Desk, DeskRow } from "@/lib/desk";
import { EngineDown, engineGet } from "@/lib/engine";
import { withTicket, type Ticket } from "@/lib/tickets";

export type QRow = DeskRow & { ticket?: Ticket };

/** `whose`: the desk's `labels=…&every=…` for this reader; `typed`: chats seen only through their ticket's type (lib/tickets byType);
 *  `byChat`: each chat's ticket. `down` is the refusing status, or the engine's words when it did not answer. */
export async function queueRows(me: Desk, whose: string, typed: Set<number>, byChat: Map<number, Ticket>, forms: Ticket[]): Promise<{ rows: QRow[]; down: number | string | null }> {
  let rows: QRow[] = [];
  let down: number | string | null = null;
  try {
    const asks = [...(me.every || me.classes.length ? [whose] : []), ...(typed.size ? ["labels=&every=true"] : [])];
    const got = await Promise.all(asks.map((w) => engineGet(`/desk/chats?${w}&show=all`)));
    const bad = got.find((res) => !res.ok);
    if (bad) down = bad.status;
    else {
      const lists = await Promise.all(got.map((res) => res.json() as Promise<DeskRow[]>));
      const own = me.every || me.classes.length ? (lists.shift() ?? []) : [];
      const seen = new Set(own.map((r) => r.id));
      const extra = (lists[0] ?? []).filter((r) => typed.has(r.id) && !seen.has(r.id));
      rows = [...own, ...extra].map((r) => withTicket(r, byChat.get(r.id)));
    }
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    down = e.message;
  }
  // a parent's form is a ticket too: a row of its own (no chat, no name: the ticket holds none)
  for (const f of forms)
    rows.push({ id: 0, labels: f.class_label ? [f.class_label] : [], topic: f.type_code, who: "A parent's form", child: null, last: "Form", last_from: "parent", since: Math.floor(new Date(f.opened_at).getTime() / 1000), state: f.state === "open" && !f.replied_at ? "waiting" : "answered", ticket: f });
  return { rows, down };
}
