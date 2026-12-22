import { createHmac } from "node:crypto";
import { sql, TENANT_SLUG } from "./db";
import { secret as authSecret } from "./session-cookie";
import { sendNotes } from "./feedback-send";
import { toolIssues, type IssueState } from "./github";
import { issueTitle, seenAs, type Note, type NoteKind, type Seen } from "./feedback-words";
import { schoolZone } from "./school-clock";
import { siteUrl } from "./site-url";

// A note from staff, kept first and then sent to GitHub as one issue (goals/feed_report_from_the_tool.yaml). Kept
// first, so a note is never lost: GitHub not connected leaves it `saved`, GitHub refusing leaves it `failed`, and each
// later visit to the form tries the waiting ones again, oldest first (`feedback.send_per_try`), while `engine live watch`
// says how many wait. A try holds its note for a minute (`tried_at`), so two visits at once never make two issues. The sending itself is lib/feedback-send.ts, which bin/sync-reports runs too.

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

/** Keeps a note with its screenshot, in one statement, and gives it its ticket number (ADR 0290); on the practice site the number comes later, from the live list. */
export async function saveNote(n: Omit<Note, "at">, reporter: string, picture: File | null): Promise<{ id: string; number: number | null }> {
  const practice = practiceSite();
  const bytes = picture ? Buffer.from(await picture.arrayBuffer()) : null;
  const [row] = await sql<{ id: string; number: number | null }[]>`
    with note as (
    insert into staff_note (tenant_id, kind, doing, happened, how_often, route, role, classes, browser, reporter, site, number)
    select id, ${n.kind}, ${n.doing}, ${n.happened}, ${n.howOften}, ${n.route}, ${n.role}, ${n.classes}, ${n.browser},
           ${reporter}, ${practice ? "practice" : "live"}, case when ${practice} then null else nextval('staff_note_number') end
    from tenant where slug = ${TENANT_SLUG}
    returning id, number, tenant_id
    ), shot as (
      insert into staff_note_shot (note_id, tenant_id, type, bytes)
      select id, tenant_id, ${picture?.type ?? null}, ${bytes} from note where ${bytes !== null}
    )
    select id, number from note`;
  return row;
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

/** The screenshot of a note, for the route that opens it to School setup. */
export async function shotOf(note: string): Promise<{ type: string; bytes: Buffer } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(note)) return null;
  const [row] = await sql<{ type: string; bytes: Buffer }[]>`select type, bytes from staff_note_shot where note_id = ${note}`;
  return row ?? null;
}

/** The practice site (staging, ADR 0250): what is written here is brought to the live list by bin/sync-reports, which gives it its number. */
export const practiceSite = (): boolean => process.env.PRACTICE_SITE === "1";

/** This note first, then the oldest others still waiting, `feedback.send_per_try` in all. The practice site sends none itself. */
export async function sendWaiting(first?: string): Promise<void> {
  if (practiceSite()) return;
  const [{ perTry }, zone] = await Promise.all([limits(), schoolZone()]);
  await sendNotes(sql, { first, most: perTry, zone, site: siteUrl() ?? "" });
}

export type MyReport = { id: string; number: number | null; kind: NoteKind; route: string; title: string; created_at: Date; seen: Seen };
/** One line of the list of every report (ADR 0290). */
export type AnyReport = MyReport & { words: string; site: "live" | "practice"; role: string; classes: string; issue: number | null; shot: boolean };

type ListRow = { id: string; number: number | null; kind: NoteKind; route: string; doing: string; happened: string; created_at: Date; issue_number: number | null; state: Seen; site: "live" | "practice"; role: string; classes: string; shot: boolean };

/** Where each stands: what the row says, or, while it says only "received", what its issue says. */
async function told(rows: ListRow[]): Promise<AnyReport[]> {
  const issues = rows.some((r) => r.issue_number && r.state === "received") ? await toolIssues() : new Map<number, IssueState>();
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    kind: r.kind,
    route: r.route,
    title: issueTitle(r).replace(/\u200b/g, ""),
    words: r.happened,
    created_at: r.created_at,
    seen: r.state === "received" ? seenAs(r.issue_number ? issues.get(r.issue_number) : undefined) : r.state,
    site: r.site,
    role: r.role,
    classes: r.classes,
    issue: r.issue_number,
    shot: r.shot,
  }));
}

/** This person's own notes, newest first, and where each stands. */
export async function myReports(reporter: string): Promise<MyReport[]> {
  return told(await sql<ListRow[]>`
    select id, number, kind, route, doing, happened, created_at, issue_number, state, site, role, classes, false as shot from staff_note
    where reporter = ${reporter} order by created_at desc limit 50`);
}

/** Every report from staff, in the order they came in: the next to look at first. The page checks School setup before it calls this. */
export async function allReports(): Promise<AnyReport[]> {
  return told(await sql<ListRow[]>`
    select id, number, kind, route, doing, happened, created_at, issue_number, state, site, role, classes,
           exists (select from staff_note_shot s where s.note_id = staff_note.id) as shot
    from staff_note order by number nulls last, created_at`);
}

/** A founder's word on a report. The action checks who they are; the issue follows at the next sync. */
export async function setSeen(id: string, seen: Seen): Promise<void> {
  await sql`update staff_note set state = ${seen}, decided_at = now() where id = ${id}::uuid`;
}
