// My day as the day runs (ADR 0239): what the steps after the lessons read. Each read is the page's own pages' read (the register
// of /attendance, the tickets of /children/parents), kept to the signed-in person's classes by the same doors, and each may fail
// alone: a step that cannot be read says so and the rest of the day still shows.
import { sql } from "@/lib/db";
import { myDesk, type DeskRow } from "@/lib/desk";
import { engineGetWithin } from "@/lib/engine";
import { byType, myTickets, type Ticket } from "@/lib/tickets";
import { registerDay } from "@/app/(app)/attendance/data";

export type ClassRegister = { id: string; name: string; label: string; total: number; here: number; away: number; late: number; open: number; told: { child: string; words: string; mark: string | null }[]; kids: { id: string; name: string; mark: string | null }[] };

/** Today's register of each class the person teaches (none for a desk reader, who sees the school on /attendance). */
export async function myRegisters(email: string, today: string, zone: string): Promise<ClassRegister[] | null> {
  try {
    const desk = await myDesk();
    if (desk.every || !desk.classes.length) return [];
    const ids = desk.classes.map((c) => c.id);
    const [days, labels] = await Promise.all([
      registerDay(today, ids, new Set(ids), email, zone),
      sql<{ id: string; label: string }[]>`select id::text, label from school_class where id = any(${ids}::uuid[])`,
    ]);
    const label = new Map(labels.map((l) => [l.id, l.label]));
    return days.map((d) => ({
      id: d.id,
      name: d.name,
      label: label.get(d.id) ?? d.name,
      total: d.kids.length,
      here: d.kids.filter((k) => k.mark === "here").length,
      away: d.kids.filter((k) => k.mark === "away").length,
      late: d.kids.filter((k) => k.mark === "late").length,
      open: d.kids.filter((k) => !k.mark).length,
      told: d.kids.filter((k) => k.told).map((k) => ({ child: k.name, words: k.words ?? "", mark: k.mark })),
      // every child of the class, for Today's My class (who is away) and the note's child picker (ADR 0263)
      kids: d.kids.map((k) => ({ id: k.id, name: k.name, mark: k.mark })),
    }));
  } catch {
    return null;
  }
}

/** The person's open tickets not yet answered: the late first, then the highest level, then the due soonest. */
export async function myOpenTickets(): Promise<Ticket[] | null> {
  try {
    const all = await myTickets();
    const due = (t: Ticket) => (t.reply_due ? new Date(t.reply_due).getTime() : Infinity);
    return all
      .filter((t) => t.state === "open" && !t.replied_at)
      .sort((a, b) => Number(b.late) - Number(a.late) || b.level - a.level || due(a) - due(b));
  } catch {
    return null;
  }
}

/** Who wrote each waiting chat, "Parent · child", by chat number: read through the same door as /children/parents (the engine's desk
 *  list, kept to the person's classes, plus chats seen only through their ticket's type). A ticket holds no name (ADR 0232), so
 *  without this My day said only "Admissions" (17 Dec audit). Any failure leaves the names out; the rows still show. */
export async function ticketNames(tickets: readonly Ticket[] | null): Promise<Map<number, string>> {
  const chats = new Set((tickets ?? []).flatMap((t) => (t.conversation == null ? [] : [t.conversation])));
  if (!chats.size) return new Map();
  try {
    const [desk, all] = await Promise.all([myDesk(), myTickets()]);
    const typed = byType(all, desk);
    const asks = [...(desk.every || desk.classes.length ? [`labels=${desk.classes.map((c) => c.label).join(",")}&every=${desk.every}`] : []), ...(typed.size ? ["labels=&every=true"] : [])];
    const got = await Promise.all(asks.map(async (w) => {
      const res = await engineGetWithin(`/desk/chats?${w}&show=all`, 2500); // My day must not wait on the chat server
      return res.ok ? ((await res.json()) as DeskRow[]) : [];
    }));
    const names = new Map<number, string>();
    for (const [i, rows] of got.entries())
      for (const r of rows) {
        const own = desk.every || desk.classes.length ? i === 0 : false;
        if (chats.has(r.id) && (own || typed.has(r.id)) && !names.has(r.id)) names.set(r.id, [r.who, r.child].filter(Boolean).join(" · "));
      }
    return names;
  } catch {
    return new Map();
  }
}

/** The labels of classes by id (the /make pages' address of a class is its label). */
export async function classLabels(ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await sql<{ id: string; label: string }[]>`select id::text, label from school_class where id = any(${[...ids]}::uuid[])`;
  return new Map(rows.map((r) => [r.id, r.label]));
}
