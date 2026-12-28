"use server";

import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { partOn } from "@/lib/parent-pages";
import { requireParent } from "@/lib/parent-session";

/** A refusal travels as one of these codes in `?refused=`, never as words (the page maps each to a fixed sentence). */
type Refusal = "type" | "child" | "days" | "words" | "files" | "failed";

/** What the database takes (pii.parent_request_file, ADR 0273). A voice note recorded with codecs (`audio/webm;codecs=opus`) is its
 *  plain type; a photo or file of any other type is refused as "files". */
const MIMES = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/aac", "image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"];
const MAX_FILES = 4;
const MAX_BYTES = 4 * 1024 * 1024;

/** The refusal a database error means, or null when it is not one (an outage, anything else: rethrow it). By the error's
 *  `code`: 42501 a child not the parent's, 23514 a failed check, 22P02 a bad uuid → "failed"; 22007, 22008 a bad or impossible
 *  date → "days". Never logs the error or the parent's words. */
function refusalOf(e: unknown): Refusal | null {
  const code = typeof e === "object" && e !== null ? (e as { code?: unknown }).code : undefined;
  if (code === "42501" || code === "23514" || code === "22P02") return "failed";
  if (code === "22007" || code === "22008") return "days";
  return null;
}

/** A day as the form must carry it (ADR 0164 item 5): exactly `YYYY-MM-DD` and a real calendar day. */
function isDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** A resend (ADR 0164 item 5): any of `pii.parent_requests(parent)` made in the last 2 minutes has this kind, words, child and days.
 *  Only a message with no files is checked: a file makes a message its own. Never logs the words. */
async function sentJustNow(parent: string, kind: string, child: string | null, body: string, from: string | null, to: string | null): Promise<boolean> {
  const [row] = await sql<{ same: boolean }[]>`
    select exists (
      select 1 from pii.parent_requests(${parent}) r
      where r.created_at > now() - interval '2 minutes' and r.kind = ${kind}
        and r.child_id is not distinct from ${child}::uuid and r.body = ${body}
        and r.absent_from is not distinct from ${from}::date and r.absent_to is not distinct from ${to}::date) as same`;
  return row?.same === true;
}

/** Files "Tell the school" (ADR 0273) for the signed-in parent through `pii.file_parent_request_typed`, or redirects back to
 *  `/parent/send?type=<type>&refused=<code>`; success → `/parent?sent=1`. The type is one of the school's ticket types (checked by the
 *  database; none picked is "other"); an absence needs a child and two days in order. `child` "all" files one request a child for an absence, else one about
 *  no single child. Words, or at least one file. Files: up to 4, 4 MB in all, of the kinds in MIMES; sent as base64 in one JSON
 *  argument so the request and its files are written in one statement. A view (the office seeing as parent) never acts. */
export async function sendRequest(form: FormData): Promise<void> {
  const me = await requireParent();
  await partOn("messages"); // a form left open on a phone files nothing once messages are switched off
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const picked = text("type");
  const type = picked || "other"; // nothing picked: filed as Other, and the school sorts it (a parent is never stopped for it)
  const childPick = text("child");
  const body = String(form.get("body") ?? "")
    .slice(0, 2000)
    .trim();
  const absence = type === "absence";
  const from = absence ? text("from") || null : null;
  const to = absence ? text("to") || null : null;
  const back = picked ? `type=${encodeURIComponent(picked)}` : "kind=concern";
  const refuse = (code: Refusal): never => redirect(`/parent/send?${back}&refused=${code}`);

  const raw = form.getAll("file").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && f.size > 0);
  const kinds = form.getAll("file_kind").map(String);
  if (!/^[a-z_]{1,40}$/.test(type)) refuse("type");
  if (absence && !childPick) refuse("child");
  if (absence && (!from || !to || !isDay(from) || !isDay(to) || to < from)) refuse("days");
  if (raw.length > MAX_FILES || raw.reduce((a, f) => a + f.size, 0) > MAX_BYTES) refuse("files");
  const files = [];
  for (const [i, f] of raw.entries()) {
    const mime = f.type.split(";")[0].trim().toLowerCase();
    if (!MIMES.includes(mime)) refuse("files");
    const kind = kinds[i] === "voice" || mime.startsWith("audio/") ? "voice" : mime.startsWith("image/") ? "photo" : "file";
    files.push({ kind, name: (f.name || kind).slice(0, 120), mime, data: Buffer.from(await f.arrayBuffer()).toString("base64") });
  }
  if (!body && files.length === 0) refuse("words");

  let children: (string | null)[] = [childPick && childPick !== "all" ? childPick : null];
  if (childPick === "all" && absence) {
    children = (await sql<{ child_id: string }[]>`select child_id::text from pii.parent_children(${me.id})`).map((c) => c.child_id);
    if (!children.length) refuse("child");
  }

  let refused: Refusal | null = null;
  try {
    const kind = absence ? "absence" : type === "grievance" ? "grievance" : "concern";
    const fresh: (string | null)[] = [];
    for (const child of children) if (files.length > 0 || !(await sentJustNow(me.id, kind, child, body, from, to))) fresh.push(child);
    // one statement for every child, so an absence for all is filed for all or for none
    if (fresh.length)
      await sql`select pii.file_parent_request_typed(${me.id}, c, ${type}, ${body}, ${from}::date, ${to}::date, ${sql.json(files)})
                from unnest(${fresh}::uuid[]) as c`;
  } catch (e) {
    refused = refusalOf(e);
    if (!refused) throw e;
  }
  if (refused) refuse(refused);
  redirect("/parent?sent=1");
}
