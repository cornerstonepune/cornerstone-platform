"use server";

import { revalidatePath } from "next/cache";
import { assessmentHref } from "@/lib/assessment-ui";
import { deciding, mustSee } from "@/lib/decides";
import { sql } from "@/lib/db";
import { EngineDown, enginePost, engineSend } from "@/lib/engine";
import { signPaperOff } from "@/lib/sign-off";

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

// ---- a whole paper in one press (S22 C1 and C6, ADR 0137 point 4). Both answer the page, which then goes on by itself: neither redirects. ----

export type SignedOff = { ok: true; marks: Record<string, Mark | "judge"> } | { ok: false; error: string; at?: string; marks: Record<string, Mark | "judge"> };

/** "All correct": every row that waits is confirmed as the page shows it (its reading as it stands, in the person's name, marked by the
 *  engine as a reading typed is), and the paper is signed off by the one sign-off (`signPaperOff`). A row the engine cannot reach or cannot
 *  mark stops it there: what was confirmed stays confirmed, nothing is signed off, and the answer names the row. Pressed again (a double
 *  press, or a retry after an answer that never arrived) it writes nothing twice: a row this person has already said the same of, or one
 *  already signed off, is left as it is. */
export async function signOffAll(input: { paper: string; rows: { result: string; wrote: string; blank?: boolean }[] }): Promise<SignedOff> {
  const me = await deciding("answers");
  await deciding("papers");
  const { paper } = input;
  const rows = Array.isArray(input.rows) ? input.rows.slice(0, 200) : [];
  const marks: Record<string, Mark | "judge"> = {};
  if (!UUID.test(paper) || !rows.every((r) => UUID.test(r.result))) return { ok: false, error: "That is not a paper to sign off.", marks };
  await mustSee(me, "answers", [{ sheet: paper }, ...rows.map((r) => ({ result: r.result }))]);
  // the paper's own answers as they stand, each with the newest word a person has said of what is written
  const live = () => sql<{ id: string; status: string; state: string; working_shown: string; said: string | null; by: string | null }[]>`
    select r.id, r.status, r.state, r.working_shown, k.human_read as said, k.by
    from item_result r join capture c on c.id = r.capture_id
    left join lateral (select rc.human_read, rc.by from read_correction rc where rc.item_result_id = r.id and rc.judged is null
                       order by rc.created_at desc limit 1) k on true
    where c.sheet_instance_id = ${paper}::uuid and c.superseded_by is null`;
  const waits = (r: { status: string }) => r.status === "unreadable" || r.status === "needs_teacher";
  const before = new Map((await live()).map((r) => [r.id, r]));
  if (!rows.every((r) => before.has(r.result))) return { ok: false, error: "This page was opened before the paper was read again. Reload it and try again.", marks };
  for (const r of rows) {
    const wrote = r.blank ? "" : String(r.wrote ?? "").trim().slice(0, 40);
    if (!wrote && !r.blank) return { ok: false, error: "An answer has no reading: type what the child wrote, or press Blank.", at: r.result, marks };
    const now = before.get(r.result)!;
    if (now.state === "confirmed" || (!waits(now) && now.by === me.email && now.said === wrote)) continue; // said already: not said twice
    try {
      await enginePost("/capture/correct", { result_id: r.result, human_read: wrote, by: me.email });
    } catch (e) {
      if (!(e instanceof EngineDown)) throw e;
      return { ok: false, error: e.message || "The engine is not answering; the paper was not signed off.", at: r.result, marks };
    }
  }
  const after = await live();
  for (const r of after) marks[r.id] = markOf(r);
  const left = after.find(waits);
  if (left) return { ok: false, error: "An answer still needs you: code could not mark what is written there. Nothing was signed off.", at: left.id, marks };
  const said = await signPaperOff(me, paper);
  if (said === "done") return { ok: true, marks };
  return { ok: false, error: said === "left" ? "Answers are still left to judge on this paper; nothing was signed off." : "This copy is no child's paper; nothing was signed off.", marks };
}

/** The papers not back, each marked away (S22 C6): a paper held away does not hold the assessment back. The same two checks and the same
 *  word to the engine as the assessment's own "Away: hold it for later" (`awayThis`, which answers only by sending the browser on, so the
 *  page cannot ask it for several papers); stops at the first one the engine refuses, and says what it said. */
export async function markAway(input: { key: string; qrs: string[] }): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await deciding("papers");
  const qrs = [...new Set(Array.isArray(input.qrs) ? input.qrs.map(String) : [])].slice(0, 200);
  await mustSee(me, "papers", qrs.map((qr) => ({ qr })));
  for (const qr of qrs) {
    try {
      const res = await engineSend("/papers/absent", { qr, away: true, by: me.email });
      if (!res.ok) return { ok: false, error: ((await res.json().catch(() => ({}))) as { detail?: string }).detail ?? "The engine would not take it." };
    } catch (e) {
      if (!(e instanceof EngineDown)) throw e;
      return { ok: false, error: "The engine is not answering; not every paper was marked away." };
    }
  }
  revalidatePath(assessmentHref(String(input.key ?? "")));
  return { ok: true };
}
