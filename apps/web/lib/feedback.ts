import { createHmac } from "node:crypto";
import { sql, TENANT_SLUG } from "./db";
import { secret as authSecret } from "./session-cookie";
import { createIssue, FROM_THE_TOOL, toolIssues } from "./github";
import { issueBody, issueTitle, KINDS, seenAs, type Note, type NoteKind, type HowOften, type Seen } from "./feedback-words";
import { schoolZone } from "./school-clock";
import { siteUrl } from "./site-url";

// A note from staff, kept first and then sent to GitHub as one issue (goals/feed_report_from_the_tool.yaml). Kept
// first, so a note is never lost: GitHub not connected leaves it `saved`, GitHub refusing leaves it `failed`, and each
// later visit to the form tries the waiting ones again, oldest first (`feedback.send_per_try`), while `engine live watch`
// says how many wait. A try holds its note for a minute (`tried_at`), so two visits at once never make two issues.

/** Who wrote a note, as the row keeps it: an HMAC of their email under the site's secret. It counts a person's notes
 *  and finds their own, and names nobody. */
export function reporterMark(email: string): string {
  return createHmac("sha256", authSecret()).update(`staff_note.${email.toLowerCase()}`).digest("hex").slice(0, 32);
}

export type Limits = { perHour: number; maxChars: number; perTry: number };

export async function limits(): Promise<Limits> {
  const [row] = await sql<{ per_hour: number; max_chars: number; per_try: number }[]>`
    select (select value::numeric from config where key = 'feedback.max_per_hour')::int as per_hour,
           (select value::numeric from config where key = 'feedback.max_chars')::int as max_chars,
           (select value::numeric from config where key = 'feedback.send_per_try')::int as per_try`;
  return { perHour: row?.per_hour ?? 5, maxChars: row?.max_chars ?? 2000, perTry: row?.per_try ?? 5 };
}

/** True when this person has already sent `feedback.max_per_hour` notes in the last hour. */
export async function tooMany(reporter: string, perHour: number): Promise<boolean> {
  const [row] = await sql<{ n: number }[]>`
    select count(*)::int as n from staff_note where reporter = ${reporter} and created_at > now() - interval '1 hour'`;
  return (row?.n ?? 0) >= perHour;
}

export async function saveNote(n: Omit<Note, "at">, reporter: string): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into staff_note (tenant_id, kind, doing, happened, how_often, route, role, classes, browser, reporter)
    select id, ${n.kind}, ${n.doing}, ${n.happened}, ${n.howOften}, ${n.route}, ${n.role}, ${n.classes}, ${n.browser},
           ${reporter}
    from tenant where slug = ${TENANT_SLUG}
    returning id`;
  return row.id;
}

// A screenshot sent with a note (ADR 0242): kept here, never sent to GitHub (the repository is public and a screen of this
// site shows children's names). The issue says there is one and where School setup opens it.
const SHOT_TYPES = ["image/png", "image/jpeg", "image/webp"];
const SHOT_MAX = 3 * 1024 * 1024;

/** Why a picture is refused, in words, or null. */
export function shotRefusal(f: File): string | null {
  if (!SHOT_TYPES.includes(f.type)) return "The screenshot must be a picture (PNG, JPEG or WebP).";
  if (f.size > SHOT_MAX) return "The screenshot is too large. Please send a smaller one.";
  return null;
}

export async function keepShot(note: string, f: File): Promise<void> {
  const bytes = Buffer.from(await f.arrayBuffer());
  await sql`
    insert into staff_note_shot (note_id, tenant_id, type, bytes)
    select ${note}, tenant_id, ${f.type}, ${bytes} from staff_note where id = ${note}`;
}

/** The screenshot of a note, for the route that opens it to School setup. */
export async function shotOf(note: string): Promise<{ type: string; bytes: Buffer } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(note)) return null;
  const [row] = await sql<{ type: string; bytes: Buffer }[]>`select type, bytes from staff_note_shot where note_id = ${note}`;
  return row ?? null;
}

/** The line the issue carries when the note has a screenshot: where it is opened, never the picture. */
export function shotLine(note: string): string {
  return `**Screenshot:** sent with the note and kept in the console, for School setup only: ${siteUrl() ?? ""}/feedback/shot/${note}`;
}

type Row = {
  id: string;
  kind: NoteKind;
  doing: string;
  happened: string;
  how_often: HowOften | null;
  route: string;
  role: string;
  classes: string;
  browser: string;
  created_at: Date;
  has_shot: boolean;
};

/** Sends one note if no other try holds it: the claim and the check are one statement, so only one try wins. */
async function send(id: string): Promise<void> {
  const [n] = await sql<Row[]>`
    update staff_note set tried_at = now()
    where id = ${id} and status <> 'sent' and (tried_at is null or tried_at < now() - interval '1 minute')
    returning id, kind, doing, happened, how_often, route, role, classes, browser, created_at,
      exists (select from staff_note_shot s where s.note_id = staff_note.id) as has_shot`;
  if (!n) return;
  const note: Note = { ...n, howOften: n.how_often, at: new Date(n.created_at) };
  const body = issueBody(note, await schoolZone()) + (n.has_shot ? `\n\n${shotLine(n.id)}` : "");
  const made = await createIssue(issueTitle(note), body, [FROM_THE_TOOL, KINDS[n.kind].label]);
  if (typeof made === "object") {
    await sql`update staff_note set status = 'sent', issue_number = ${made.number} where id = ${id}`;
  } else if (made === "failed") {
    await sql`update staff_note set status = 'failed' where id = ${id}`;
  }
  // "not connected": the note stays `saved`, and the health check says so
}

/** This note first, then the oldest others still waiting, `feedback.send_per_try` in all. */
export async function sendWaiting(first?: string): Promise<void> {
  const { perTry } = await limits();
  const rows = await sql<{ id: string }[]>`
    select id from staff_note where status <> 'sent' order by (id = ${first ?? null}::uuid) desc nulls last, created_at
    limit ${perTry}`;
  for (const r of rows) await send(r.id);
}

export type MyReport = { id: string; kind: NoteKind; route: string; title: string; created_at: Date; seen: Seen };

/** This person's own notes, newest first, as received, taken up or done. */
export async function myReports(reporter: string): Promise<MyReport[]> {
  const rows = await sql<{ id: string; kind: NoteKind; route: string; doing: string; happened: string; created_at: Date; issue_number: number | null }[]>`
    select id, kind, route, doing, happened, created_at, issue_number from staff_note
    where reporter = ${reporter} order by created_at desc limit 50`;
  const issues = rows.some((r) => r.issue_number) ? await toolIssues() : new Map();
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    route: r.route,
    title: issueTitle(r).replace(/​/g, ""),
    created_at: r.created_at,
    seen: seenAs(r.issue_number ? issues.get(r.issue_number) : undefined),
  }));
}
