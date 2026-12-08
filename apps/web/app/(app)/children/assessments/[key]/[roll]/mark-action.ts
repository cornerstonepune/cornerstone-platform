"use server";

import { mustHold } from "@/lib/rights";
import { revalidatePath } from "next/cache";
import { assessmentHref } from "@/lib/assessment-ui";
import { deciding, mustSee } from "@/lib/decides";
import { sql } from "@/lib/db";
import { keyedSql, lastWord } from "@/lib/own-box";
import { EngineDown, enginePost, engineSend } from "@/lib/engine";
import { paperAnswers, shownOf } from "@/lib/queries-read";
import { waits } from "@/lib/reading-words";
import { SIGN_OFF_SAYS, signPaperOff } from "@/lib/sign-off";
import { notTheirs } from "@/lib/whose-page";
import { qLabel } from "./question-label";

const UUID = /^[0-9a-f-]{36}$/;
export type Mark = "right" | "wrong" | "working" | "blank";
/** What a save answers: the mark the engine gave, and what is now stored of the answer (`shownOf`), which the page sends with its next save. */
export type Saved = { ok: true; mark: Mark | "judge"; shown: string } | { ok: false; error: string; moved?: boolean; locked?: boolean };
const STATUS = { right: "correct", wrong: "wrong", working: "wrong", blank: "blank" } as const;
/** An answer's mark as its row stands: the three signals stay three (rule 5), and "judge" is an answer code has not marked. */
const markOf = (r: { status: string; working_shown: string }): Mark | "judge" =>
  r.status === "correct" ? "right" : r.status === "blank" ? "blank" : r.status === "wrong" ? (r.working_shown !== "none" ? "working" : "wrong") : "judge";
const waiting = (r: { status: string }) => r.status === "unreadable" || r.status === "needs_teacher";
/** The very word is stored already: on an answer that no longer waits, whoever said it; on one that still waits (words code cannot mark),
 *  where this person said it. Said again it is not a second fact, and nothing is written. */
const saidAlready = (a: { status: string; human_read: string | null; corrected_by: string | null }, wrote: string, by: string) =>
  a.human_read === wrote && (!waiting(a) || a.corrected_by === by);
const MOVED_HERE = "another person has said what is written since this page was opened. Look again, then press.";
const MOVED = "Another person has said what is written here since this page was opened. Look at it again.";
const REREAD = "This paper was read again since the page was opened: its answers are shown again.";

type Stored = { id: string; status: string; state: string; working_shown: string; capture_id: string; file_page: number; human_read: string | null; corrected_by: string | null; read: string; keyed: boolean };
/** This paper's own live answers as they are stored now (all of them, or the ones named), each with the newest thing a person said of what
 *  is written (`lastWord`, as the page reads it), what the reader read of it, and whether it is a number code marks (`keyedSql`). */
const stored = (paper: string, ids?: string[]) => sql<Stored[]>`
  select r.id, r.status, r.state, r.working_shown, r.capture_id,
         coalesce((r.raw_read::jsonb ->> 'file_page')::int, (r.raw_read::jsonb ->> 'page')::int, (i.spec ->> 'page')::int, 1) as file_page,
         k.human_read, k.by as corrected_by, ${keyedSql()} as keyed,
         coalesce(nullif(r.raw_read::jsonb ->> 'child_answer', ''), nullif(r.raw_read::jsonb ->> 'guess', ''), '') as read
  from item_result r join capture c on c.id = r.capture_id join item i on i.id = r.item_id
  left join lateral ${lastWord()} k on true
  where c.sheet_instance_id = ${paper}::uuid and c.superseded_by is null and (${ids ?? null}::uuid[] is null or r.id = any(${ids ?? null}::uuid[]))`;
/** One answer marked by a person's press on its row, with no page change, where code cannot mark it (a tick, a sentence, words the engine
 *  cannot read as an answer): right, wrong, wrong with working, or blank. A number with a right answer to compare with is never marked
 *  here (ADR 0137: a person says what was written, code gives the result): it is refused. Wrong with working is a wrong answer whose
 *  working shows (`working_shown`), so the three signals stay three (rule 5). Only an answer not signed off is written, and only where the
 *  press changes it, so a double press saves once. Who judged it is a `read_correction` row beside the engine's read, which carries what
 *  the row's box showed when it was pressed (the newest word a person said, else the reader's reading), so a judgement never puts an
 *  older reading back in the box. `shown` is what the page showed of the answer: where its words or its mark have changed since, it is
 *  not judged, and the page is told. A signed-off answer is not judged here: its evidence is not this action's to write again. */
export async function markAnswer(input: { result: string; paper: string; mark: string; shown: string }): Promise<Saved> {
  await mustHold("assessments");
  const me = await deciding("answers");
  const { result, paper, mark } = input;
  if (!UUID.test(result) || !UUID.test(paper) || !(mark in STATUS)) return { ok: false, error: "That is not an answer to mark." };
  await mustSee(me, "answers", [{ result }, { sheet: paper }]);
  const [was] = await stored(paper, [result]);
  if (!was) return { ok: false, error: REREAD, moved: true };
  const no = await notTheirs([was]);
  if (no) return { ok: false, error: no.said, locked: true };
  if (input.shown !== shownOf(was)) return { ok: false, error: MOVED, moved: true };
  if (was.state === "confirmed") return { ok: false, error: "This answer is signed off: its mark cannot be changed here." };
  const status = STATUS[mark as Mark];
  if (was.keyed) return { ok: false, error: "Code marks a number: type the number the child wrote in its box, or press Blank, and the result follows." };
  const working = mark === "working" ? "partial" : "none";
  await sql`
    with judged as (
      update item_result set status = ${status}, working_shown = ${working}, misconception_codes = '{}', updated_at = now()
      where id = ${result}::uuid and state = 'candidate' and (status <> ${status} or working_shown <> ${working})
      returning tenant_id, capture_id, coalesce(raw_read::jsonb ->> 'child_answer', '') as read
    )
    insert into read_correction (tenant_id, child_id, capture_id, item_result_id, model_read, human_read, by, judged)
    select j.tenant_id, si.child_id, c.id, ${result}::uuid, j.read, ${was.human_read ?? was.read}, ${me.email}, ${status}
    from judged j join capture c on c.id = j.capture_id join sheet_instance si on si.id = c.sheet_instance_id`;
  const [now] = await stored(paper, [result]);
  if (!now) return { ok: false, error: "That answer is not there." };
  const said = markOf(now);
  return said !== "judge" ? { ok: true, mark: said, shown: shownOf(now) } : { ok: false, error: "This answer could not be marked. Try again." };
}

/** What the child wrote for ONE answer, said by a person (`blank`: nothing, so blank and never wrong): the engine marks it (code does the
 *  arithmetic, not the person), and the person's word is a new `read_correction` row beside the engine's read. Words the engine cannot mark
 *  leave the answer with the person, said as "judge".
 *
 *  `shown` is what the page showed of the answer: where another person has said something since, nothing is written and the page is told
 *  (`moved`). An answer already signed off is written only on purpose (`correct`: the page's "Correct this answer"), and then as new
 *  evidence in this person's name, the old kept. */
export async function tellWritten(input: { result: string; paper: string; wrote: string; blank?: boolean; shown: string; correct?: boolean }): Promise<Saved> {
  await mustHold("assessments");
  const me = await deciding("answers");
  const { result, paper } = input;
  const wrote = input.blank ? "" : String(input.wrote ?? "").trim().slice(0, 40);
  if (!UUID.test(result) || !UUID.test(paper) || (!wrote && !input.blank)) return { ok: false, error: "Type what the child wrote first." };
  await mustSee(me, "answers", [{ result }, { sheet: paper }]);
  const [was] = await stored(paper, [result]);
  if (!was) return { ok: false, error: REREAD, moved: true };
  const no = await notTheirs([was]);
  if (no) return { ok: false, error: no.said, locked: true };
  if (saidAlready(was, wrote, me.email)) return { ok: true, mark: markOf(was), shown: shownOf(was) };
  if (input.shown !== shownOf(was)) return { ok: false, error: MOVED, moved: true };
  if (was.state === "confirmed" && !input.correct) return { ok: false, error: "This answer is signed off. Press Correct this answer to change it." };
  try {
    await enginePost("/capture/correct", { result_id: result, human_read: wrote, by: me.email, once: true });
  } catch (e) {
    if (e instanceof EngineDown) return { ok: false, error: e.message || "The engine is not answering; nothing was changed." };
    throw e;
  }
  const [now] = await stored(paper, [result]);
  if (!now) return { ok: false, error: "That answer is not there." };
  return { ok: true, mark: markOf(now), shown: shownOf(now) };
}

// ---- a whole paper in one press (S22 C1 and C6, ADR 0137 point 4). Both answer the page, which then goes on by itself: neither redirects. ----

type Marks = Record<string, Mark | "judge">;
export type SignedOff =
  | { ok: true; marks: Marks; shown: Record<string, string> }
  | { ok: false; error: string; at?: string; moved?: string[]; locked?: boolean; marks: Marks; shown: Record<string, string> };

/** Sign-off: every row nobody said, a guess too, is confirmed as the page shows it (its reading, in the person's name, marked by the
 *  engine as a reading typed is), and the paper is signed off by the one sign-off (`signPaperOff`).
 *
 *  Nothing is written, and the page is told why, where: the paper was read again; a page of it may be another child's; an answer is not
 *  as the page showed it (`shown`: another person has said something since, so a stale page never writes over a newer word). A row the
 *  reader only guessed at is accepted like any other: sign-off is the person's word on the reading shown (ADR 0160, superseding 0137).
 *  A row the engine cannot reach or cannot mark stops it there: what was confirmed stays confirmed, nothing is signed off, and the answer
 *  names the row. Pressed again (a double press, a retry after an answer that never arrived, two people at once) it writes nothing twice:
 *  the engine writes a word once (`once`), and the sign-off holds the paper while it confirms. */
export async function signOffAll(input: { paper: string; rows: { result: string; wrote: string; blank?: boolean }[]; shown: Record<string, string> }): Promise<SignedOff> {
  await mustHold("assessments");
  const me = await deciding("answers");
  await deciding("papers");
  const { paper } = input;
  const rows = Array.isArray(input.rows) ? input.rows.slice(0, 200) : [];
  const shown = input.shown && typeof input.shown === "object" ? input.shown : {};
  const no = (error: string, more: { at?: string; moved?: string[]; locked?: boolean; marks?: Marks; shown?: Record<string, string> } = {}): SignedOff => ({ ok: false, error, marks: {}, shown: {}, ...more });
  if (!UUID.test(paper) || !rows.every((r) => UUID.test(r.result))) return no("That is not a paper to sign off.");
  await mustSee(me, "answers", [{ sheet: paper }, ...rows.map((r) => ({ result: r.result }))]);
  const answers = await paperAnswers(paper);
  const byId = new Map(answers.map((a) => [a.id, a]));
  const wrote = new Map(rows.map((r) => [r.result, r.blank ? "" : String(r.wrote ?? "").trim().slice(0, 40)]));
  if (!rows.every((r) => byId.has(r.result)) || answers.some((a) => !(a.id in shown))) return no(REREAD, { moved: answers.map((a) => a.id) });
  const theirs = await notTheirs(answers);
  if (theirs) return no(theirs.said, { locked: true });
  // an answer said already, with the very word this press would say, is as the press leaves it: not moved, and not said again
  const said = (id: string) => wrote.has(id) && saidAlready(byId.get(id)!, wrote.get(id)!, me.email);
  const moved = answers.filter((a) => shown[a.id] !== shownOf(a) && !said(a.id)).map((a) => a.id);
  if (moved.length) {
    const ns = moved.map((id) => qLabel(byId.get(id)!, answers.indexOf(byId.get(id)!)));
    return no(`Question${ns.length > 1 ? "s" : ""} ${ns.join(", ")}: ${MOVED_HERE}`, { at: moved[0], moved });
  }
  for (const r of rows) {
    const a = byId.get(r.result)!;
    const n = qLabel(a, answers.indexOf(a));
    if (!wrote.get(r.result) && !r.blank) return no(`Question ${n} has no reading: type what the child wrote, or press Blank.`, { at: a.id });
    // a box the system had no reading of (not found, ink unclear, a tick or a sentence) is blank only if a person said so, never by this press
    if (!wrote.get(r.result) && waiting(a) && waits(a)?.doubt && !(a.read ?? a.guess)) return no(`Question ${n} could not be read by the system: type what the child wrote, or B for blank.`, { at: a.id });
  }
  // the paper as it is stored after what this press wrote, for the page to show
  const standing = async () => {
    const rs = await stored(paper);
    return { marks: Object.fromEntries(rs.map((r) => [r.id, markOf(r)])), shown: Object.fromEntries(rs.map((r) => [r.id, shownOf(r)])) };
  };
  for (const r of rows) {
    if (said(r.result) || byId.get(r.result)!.state === "confirmed") continue;
    try {
      await enginePost("/capture/correct", { result_id: r.result, human_read: wrote.get(r.result)!, by: me.email, once: true });
    } catch (e) {
      if (!(e instanceof EngineDown)) throw e;
      return no(e.message || "The engine is not answering; the paper was not signed off.", { at: r.result, ...(await standing()) });
    }
  }
  const after = await stored(paper);
  const now = { marks: Object.fromEntries(after.map((r) => [r.id, markOf(r)])), shown: Object.fromEntries(after.map((r) => [r.id, shownOf(r)])) };
  // a question left out of the marks holds nothing (ADR 0168)
  const out = new Set((await sql<{ id: string }[]>`select item_result_id::text as id from answer_left_out where item_result_id = any(${after.map((r) => r.id)}::uuid[])`).map((r) => r.id));
  const left = after.find((r) => waiting(r) && !out.has(r.id));
  if (left) return no("An answer still needs you: code could not mark what is written there. Nothing was signed off.", { at: left.id, ...now });
  const signed = await signPaperOff(me, paper);
  if (signed.said === "done") return { ok: true, ...now };
  if (signed.said === "page") return no(signed.why, { locked: true, ...now });
  if (signed.said === "busy") return no(SIGN_OFF_SAYS.busy, now);
  if (signed.said === "reread") return no(`This paper ${SIGN_OFF_SAYS.reread}.`, now);
  return no(signed.said === "left" ? "Answers are still left to judge on this paper; nothing was signed off." : "This copy is no child's paper; nothing was signed off.", now);
}

/** The papers not back, each marked away (S22 C6): a paper held away does not hold the assessment back. The same two checks and the same
 *  word to the engine as the assessment's own "Away: hold it for later" (`awayThis`, which answers only by sending the browser on, so the
 *  page cannot ask it for several papers); stops at the first one the engine refuses, and says what it said. */
export async function markAway(input: { key: string; qrs: string[] }): Promise<{ ok: true } | { ok: false; error: string }> {
  await mustHold("assessments");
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
