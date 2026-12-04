"use server";

import { redirect } from "next/navigation";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { assessmentHref } from "@/lib/assessment-ui";
import { deciding, mustSee } from "@/lib/decides";
import { sql } from "@/lib/db";
import { EngineDown, enginePost } from "@/lib/engine";
import { awayThis, signOffPaper } from "../actions";

const UUID = /^[0-9a-f-]{36}$/;
export type Mark = "right" | "wrong" | "working" | "blank";
export type Marked = { ok: true; mark: Mark } | { ok: false; error: string };
const STATUS = { right: "correct", wrong: "wrong", working: "wrong", blank: "blank" } as const;
/** An answer's mark as its row stands: the three signals stay three (rule 5), and "judge" is an answer code has not marked. */
const markOf = (r: { status: string; working_shown: string }): Mark | "judge" =>
  r.status === "correct" ? "right" : r.status === "blank" ? "blank" : r.status === "wrong" ? (r.working_shown !== "none" ? "working" : "wrong") : "judge";

/** One answer settled by a press (CP-62), with no page change: right, wrong, wrong with working, or blank. Wrong with working is a wrong answer whose
 *  working shows (`working_shown`), so the three signals stay three (rule 5). Only an answer still with the person is written; one already settled
 *  is left as it is and answered as it stands, so a double press saves once. Who judged it is a `read_correction` row beside the engine's read. */
export async function markAnswer(input: { result: string; paper: string; mark: string }): Promise<Marked> {
  const me = await deciding("answers");
  const { result, paper, mark } = input;
  if (!UUID.test(result) || !UUID.test(paper) || !(mark in STATUS)) return { ok: false, error: "That is not an answer to mark." };
  await mustSee(me, "answers", [{ result }, { sheet: paper }]);
  const status = STATUS[mark as Mark];
  const working = mark === "working" ? "partial" : "none";
  await sql`
    with judged as (
      update item_result set status = ${status}, working_shown = ${working}, misconception_codes = '{}', updated_at = now()
      where id = ${result}::uuid and state = 'candidate' and status = 'needs_teacher'
      returning tenant_id, capture_id, coalesce(raw_read::jsonb ->> 'child_answer', '') as read
    )
    insert into read_correction (tenant_id, child_id, capture_id, item_result_id, model_read, human_read, by, judged)
    select j.tenant_id, si.child_id, c.id, ${result}::uuid, j.read, j.read, ${me.email}, ${status}
    from judged j join capture c on c.id = j.capture_id join sheet_instance si on si.id = c.sheet_instance_id`;
  const [now] = await sql<{ status: string; working_shown: string }[]>`select status, working_shown from item_result where id = ${result}::uuid`;
  if (!now) return { ok: false, error: "That answer is not there." };
  const said = markOf(now);
  return said !== "judge" ? { ok: true, mark: said } : { ok: false, error: "The engine has not read this one yet, so it cannot be marked here." };
}

/** What the child wrote for ONE answer, typed by a person (`blank`: nothing, so blank and never wrong): the engine marks it (code does the arithmetic,
 *  not the person), and the person's word is a new `read_correction` row beside the engine's read. Words the engine cannot mark leave the answer with
 *  the person, said as "judge". */
export async function tellWritten(input: { result: string; paper: string; wrote: string; blank?: boolean }): Promise<{ ok: true; mark: Mark | "judge" } | { ok: false; error: string }> {
  const me = await deciding("answers");
  const { result, paper } = input;
  const wrote = input.blank ? "" : String(input.wrote ?? "").trim().slice(0, 40);
  if (!UUID.test(result) || !UUID.test(paper) || (!wrote && !input.blank)) return { ok: false, error: "Type what the child wrote first." };
  await mustSee(me, "answers", [{ result }, { sheet: paper }]);
  try {
    await enginePost("/capture/correct", { result_id: result, human_read: wrote, by: me.email });
  } catch (e) {
    if (e instanceof EngineDown) return { ok: false, error: e.message || "The engine is not answering; nothing was changed." };
    throw e;
  }
  const [now] = await sql<{ status: string; working_shown: string }[]>`select status, working_shown from item_result where id = ${result}::uuid`;
  if (!now) return { ok: false, error: "That answer is not there." };
  return { ok: true, mark: markOf(now) };
}

// ---- a whole paper in one press (S22 C1 and C6, ADR 0137 point 4) ----

/** Where one of the assessment's own form actions sends the browser (each ends in a redirect), taken here without leaving the page.
 *  shortcut: Next's redirect helpers are read from their internal path, upgrade when the sign-off and the away action can answer without a redirect. */
async function landing(run: () => Promise<void>): Promise<string> {
  try {
    await run();
  } catch (e) {
    if (isRedirectError(e)) return getURLFromRedirectError(e);
    throw e;
  }
  return "";
}
/** What the action said where it went back to its assessment having refused (`?said=`), or null where it did what was asked; anywhere else
 *  it sent the browser (the page that says whose decision it is) is where the browser goes. */
function refusal(to: string, key: string): string | null {
  const home = assessmentHref(key);
  if (to !== home && !to.startsWith(`${home}?`)) redirect(to || "/children/assessments");
  return new URLSearchParams(to.split("?")[1] ?? "").get("said");
}

export type SignedOff = { ok: true; marks: Record<string, Mark | "judge"> } | { ok: false; error: string; at?: string; marks: Record<string, Mark | "judge"> };

/** "All correct": every row that waits is confirmed as the page shows it (its reading as it stands, in the person's name, marked by the
 *  engine as a reading typed is), and the paper is signed off by the assessment's one sign-off (`signOffPaper`). A row the engine cannot
 *  reach or cannot mark stops it there: what was confirmed stays confirmed, nothing is signed off, and the answer names the row. */
export async function signOffAll(input: { key: string; paper: string; rows: { result: string; wrote: string; blank?: boolean }[] }): Promise<SignedOff> {
  const me = await deciding("answers");
  const { key, paper } = input;
  const rows = Array.isArray(input.rows) ? input.rows.slice(0, 200) : [];
  const marks: Record<string, Mark | "judge"> = {};
  if (!UUID.test(paper) || !rows.every((r) => UUID.test(r.result))) return { ok: false, error: "That is not a paper to sign off.", marks };
  await mustSee(me, "answers", [{ sheet: paper }, ...rows.map((r) => ({ result: r.result }))]);
  const live = () => sql<{ id: string; status: string; working_shown: string }[]>`
    select r.id, r.status, r.working_shown from item_result r join capture c on c.id = r.capture_id
    where c.sheet_instance_id = ${paper}::uuid and c.superseded_by is null`;
  const own = new Set((await live()).map((r) => r.id));
  if (!rows.every((r) => own.has(r.result))) return { ok: false, error: "This page was opened before the paper was read again. Reload it and try again.", marks };
  for (const r of rows) {
    const wrote = r.blank ? "" : String(r.wrote ?? "").trim().slice(0, 40);
    if (!wrote && !r.blank) return { ok: false, error: "An answer has no reading: type what the child wrote, or press Blank.", at: r.result, marks };
    try {
      await enginePost("/capture/correct", { result_id: r.result, human_read: wrote, by: me.email });
    } catch (e) {
      if (!(e instanceof EngineDown)) throw e;
      return { ok: false, error: e.message || "The engine is not answering; the paper was not signed off.", at: r.result, marks };
    }
  }
  const now = await live();
  for (const r of now) marks[r.id] = markOf(r);
  const left = now.find((r) => r.status === "unreadable" || r.status === "needs_teacher");
  if (left) return { ok: false, error: "An answer still needs you: code could not mark what is written there. Nothing was signed off.", at: left.id, marks };
  const f = new FormData();
  f.set("key", key);
  f.set("paper_id", paper);
  const no = refusal(await landing(() => signOffPaper(f)), key);
  return no ? { ok: false, error: no, marks } : { ok: true, marks };
}

/** The papers not back, each marked away by the assessment's own action, one call a paper (S22 C6): a paper held away does not hold the
 *  assessment back. Stops at the first one refused, and says what was said. */
export async function markAway(input: { key: string; qrs: string[] }): Promise<{ ok: true } | { ok: false; error: string }> {
  const qrs = [...new Set(Array.isArray(input.qrs) ? input.qrs.map(String) : [])].slice(0, 200);
  for (const qr of qrs) {
    const f = new FormData();
    f.set("key", input.key);
    f.set("qr", qr);
    f.set("away", "yes");
    const no = refusal(await landing(() => awayThis(f)), input.key);
    if (no) return { ok: false, error: no };
  }
  return { ok: true };
}
