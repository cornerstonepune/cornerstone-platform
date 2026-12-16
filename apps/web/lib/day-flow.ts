// My day as the day runs (ADR 0239): what the steps after the lessons read. Each read is the page's own pages' read (the register
// of /attendance, the tickets of /children/parents), kept to the signed-in person's classes by the same doors, and each may fail
// alone: a step that cannot be read says so and the rest of the day still shows.
import { sql } from "@/lib/db";
import { myDesk } from "@/lib/desk";
import { myTickets, type Ticket } from "@/lib/tickets";
import { registerDay } from "@/app/(app)/attendance/data";

export type ClassRegister = { id: string; name: string; label: string; total: number; here: number; away: number; late: number; open: number; told: { child: string; words: string; mark: string | null }[] };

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

/** The labels of classes by id (the /make pages' address of a class is its label). */
export async function classLabels(ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await sql<{ id: string; label: string }[]>`select id::text, label from school_class where id = any(${[...ids]}::uuid[])`;
  return new Map(rows.map((r) => [r.id, r.label]));
}
