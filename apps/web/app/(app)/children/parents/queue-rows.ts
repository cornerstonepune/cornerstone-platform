// The rows of Parent questions' queue (ADR 0233, 0236, 0273): the WhatsApp chats the engine's desk lists for this reader, each with its
// ticket, then a row for every parent's form. A form needs no desk, so when the desk refuses or is down the forms are still listed and
// `down` says why the chats are not (the page shows it above the queue, or alone when there is no form).
import type { Desk, DeskRow } from "@/lib/desk";
import { sql } from "@/lib/db";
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
  // a parent's form is a ticket too: a row of its own. The ticket holds no name, so a waiting one is read through the form's own door
  // (`pii.ticket_form`: only a ticket this person sees, each child's read in the access log); an answered one keeps the plain words.
  const isWaiting = (f: Ticket) => f.state === "open" && !f.replied_at;
  const ids = forms.filter(isWaiting).map((f) => f.id);
  const said = ids.length
    ? await sql<{ id: string; child_name: string | null; parent_first_name: string | null; body: string | null }[]>`
        select t.id::text, f.child_name, f.parent_first_name, f.body from unnest(${ids}::uuid[]) t(id) cross join lateral pii.ticket_form(t.id) f`
    : [];
  const byId = new Map(said.map((x) => [x.id, x]));
  for (const f of forms) {
    const x = byId.get(f.id);
    rows.push({ id: 0, labels: f.class_label ? [f.class_label] : [], topic: f.type_code, who: x?.parent_first_name ?? "A parent's form", child: x?.child_name ?? null, last: x?.body || "Form", last_from: "parent", since: Math.floor(new Date(f.opened_at).getTime() / 1000), state: isWaiting(f) ? "waiting" : "answered", ticket: f });
  }
  return { rows, down };
}
