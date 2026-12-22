import type postgres from "postgres";
import { issueBody, issueTitle, KINDS, type HowOften, type Note, type NoteKind } from "./feedback-words.ts";
import { createIssue, FROM_THE_TOOL } from "./github.ts";

// Sends waiting notes from staff to GitHub, one issue each. Two callers: the live site, after a note is written (lib/feedback.ts), and
// bin/sync-reports every half hour (ADR 0289). It takes its connection and settings, and names its files in full, so plain node runs it.

type Row = {
  id: string;
  number: number | null;
  kind: NoteKind;
  doing: string;
  happened: string;
  how_often: HowOften | null;
  route: string;
  role: string;
  classes: string;
  browser: string;
  created_at: Date;
  site: "live" | "practice";
  has_shot: boolean;
};
type Sending = { first?: string; most: number; zone: string; /** The live console's address. */ site: string };

/** The line the issue carries when the note has a screenshot: where it is opened, never the picture. */
const shotLine = (note: string, site: string) => `**Screenshot:** sent with the note and kept in the console, for School setup only: ${site}/feedback/shot/${note}`;

/** Sends one note if no other try holds it: the claim and the check are one statement, so only one try wins. */
async function send(sql: postgres.Sql, id: string, { zone, site }: Sending): Promise<void> {
  const [n] = await sql<Row[]>`
    update staff_note set tried_at = now()
    where id = ${id} and status <> 'sent' and (tried_at is null or tried_at < now() - interval '1 minute')
    returning id, number, kind, doing, happened, how_often, route, role, classes, browser, created_at, site,
      exists (select from staff_note_shot s where s.note_id = staff_note.id) as has_shot`;
  if (!n) return;
  const note: Note = { ...n, howOften: n.how_often, at: new Date(n.created_at) };
  const more = [
    n.number ? `**Ticket:** ${n.number}` : "",
    n.site === "practice" ? "**Written on:** the practice site, with made-up data" : "",
    n.has_shot ? shotLine(n.id, site) : "",
  ].filter(Boolean);
  const made = await createIssue(issueTitle(note), [issueBody(note, zone), ...more].join("\n\n"), [FROM_THE_TOOL, KINDS[n.kind].label]);
  if (typeof made === "object") {
    await sql`update staff_note set status = 'sent', issue_number = ${made.number} where id = ${id}`;
  } else if (made === "failed") {
    await sql`update staff_note set status = 'failed' where id = ${id}`;
  }
  // "not connected": the note stays `saved`; the sync sends it
}

/** The note `first` names, then the oldest others still waiting, `most` in all. */
export async function sendNotes(sql: postgres.Sql, s: Sending): Promise<void> {
  const rows = await sql<{ id: string }[]>`
    select id from staff_note where status <> 'sent' order by (id = ${s.first ?? null}::uuid) desc nulls last, created_at
    limit ${s.most}`;
  for (const r of rows) await send(sql, r.id, s);
}
