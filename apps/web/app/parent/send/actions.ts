"use server";

import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { requireParent } from "@/lib/parent-session";

const KINDS = ["absence", "concern", "grievance"];

/** A refusal travels as one of these codes in `?refused=`, never as words (the page maps each to a fixed sentence). */
type Refusal = "child" | "days" | "words" | "failed";

/** The refusal a database error means, or null when it is not one (an outage, anything else: rethrow it). By the error's
 *  `code` (postgres.js `PostgresError`): 42501 a child not the parent's, 23514 a failed check, 22P02 a bad uuid → "failed";
 *  22007, 22008 a bad or impossible date → "days". Never logs the error or the parent's words. */
function refusalOf(e: unknown): Refusal | null {
  const code = typeof e === "object" && e !== null ? (e as { code?: unknown }).code : undefined;
  if (code === "42501" || code === "23514" || code === "22P02") return "failed";
  if (code === "22007" || code === "22008") return "days";
  return null;
}

/** A day as the form must carry it (ADR 0164 item 5): exactly `YYYY-MM-DD` (`/^\d{4}-\d{2}-\d{2}$/`) and a real calendar day
 *  (`new Date(s + "T00:00:00Z")` is valid and its `toISOString().slice(0, 10)` is `s`). "infinity", "2027-02-30",
 *  "12027-01-01", "" → false. Two such days compare as dates when compared as text. Not exported: a "use server" module
 *  exports only async doors. */
function isDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** A resend (ADR 0164 item 5): true when the newest row of `pii.parent_requests(parent)` (newest first, the door the home
 *  page reads) has this `kind`, `body`, `child_id` (both null for none), `absent_from`/`absent_to` (as "YYYY-MM-DD", null
 *  for a concern or grievance) and was created within the last 2 minutes (compare in the database: `created_at > now() -
 *  interval '2 minutes'`). Then the action files nothing and shows "Sent" as if it had. Never logs the words. */
async function sentJustNow(
  parent: string,
  kind: string,
  child: string | null,
  body: string,
  from: string | null,
  to: string | null,
): Promise<boolean> {
  const [row] = await sql<{ same: boolean }[]>`
    select (kind = ${kind}
      and child_id is not distinct from ${child}::uuid
      and body = ${body}
      and absent_from is not distinct from ${from}::date
      and absent_to is not distinct from ${to}::date
      and created_at > now() - interval '2 minutes') as same
    from (select * from pii.parent_requests(${parent}) order by created_at desc limit 1) newest`;
  return row?.same === true;
}

/** Files the form for the signed-in parent through `pii.file_parent_request(<parent id>, child, kind, words, from, to, 'page')`,
 *  or redirects back to `/parent/send?kind=<kind>&refused=<code>` (never the words or the days); success → `/parent?sent=1`.
 *  Ticket items 3, 4, 6: `refuse(code: Refusal)`; no child for an absence → "child"; days missing or out of order → "days";
 *  no words → "words"; the database's refusal → `refusalOf(e)`, rethrowing `e` when that is null. `redirect` stays outside
 *  the `try` (it throws). A concern or grievance sends no days (as now). Days: `isDay` both, then `to < from` (ADR 0164
 *  item 5). A resend (`sentJustNow`) → `/parent?sent=1`, nothing filed. */
export async function sendRequest(form: FormData): Promise<void> {
  const me = await requireParent();
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const kind = KINDS.includes(text("kind")) ? text("kind") : "absence";
  const child = text("child") || null;
  const body = String(form.get("body") ?? "").slice(0, 2000).trim();
  const absence = kind === "absence";
  const from = absence ? text("from") || null : null;
  const to = absence ? text("to") || null : null;
  const refuse = (code: Refusal): never => redirect(`/parent/send?kind=${kind}&refused=${code}`);

  if (absence && !child) refuse("child");
  if (absence && (!from || !to || !isDay(from) || !isDay(to) || to < from)) refuse("days");
  if (!body) refuse("words");

  let refused: Refusal | null = null;
  let resent = false;
  try {
    resent = await sentJustNow(me.id, kind, child, body, from, to);
    if (!resent) await sql`select pii.file_parent_request(${me.id}, ${child}, ${kind}, ${body}, ${from}::date, ${to}::date, 'page')`;
  } catch (e) {
    refused = refusalOf(e);
    if (!refused) throw e;
  }
  if (refused) refuse(refused);
  redirect("/parent?sent=1");
}
