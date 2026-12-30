/**
 * W3 — reading papers and putting them in front of a person. Its own module so `queries.ts` stays
 * one screen per workflow, the same boundary `cli_read.py` draws on the engine side.
 *
 * The unit is the SHEET — this child's copy of this paper — not the file it arrived in. A Grade 2
 * sitting is one scanned PDF and a Grade 3 sitting is one photograph per page, and a teacher signs
 * off the paper either way.
 */
import { sql } from "./db";
import { lastWord, ownBox } from "./own-box";
import { seesSheet, type Who } from "./reach";
import { paperName, setKeySql, weekSql } from "./queries-papers";
import { paperScreensOf } from "./queries-assessment-extras";

// ---- the approval queue. One row per paper a child sat, and every answer on it.
//
// The unit is the SHEET — this child's copy of this paper — not the file it arrived in. A Grade 2
// sitting is one scanned PDF and a Grade 3 sitting is one photograph per page, and a teacher signs
// off the paper either way.

export type PaperRow = {
  id: string;
  /** The paper's own screen (Assessments, the paper): set by `papersToApprove`; null for a copy that is no child's own. */
  screen?: string | null;
  child_id: string;
  first_name: string;
  section: string;
  roll_no: string;
  paper: string;
  title: string;
  date: string | null;
  pages: number;
  files: number;
  n_results: number;
  n_flagged: number;
  n_candidate: number;
  n_confirmed: number;
  n_corrected: number;
  // The sheet's score: answers marked right, of every answer marked right, wrong or blank.
  n_right: number;
  n_scored: number;
  // answers on this paper whose question is left out of the marks (ADR 0168): they are in none of the counts above
  n_left_out: number;
  // Where each answer stands (answer_standing, the engine's one definition): settled by the engine, checked by a
  // person, or still waiting for one.
  n_engine: number;
  n_person: number;
  n_waiting: number;
  // The worksheet this copy is of — the same printed paper across children — and its name.
  worksheet: string;
};

const paperRows = (where: ReturnType<typeof sql>, actor: string) => sql<PaperRow[]>`
  select si.id, si.child_id, p.first_name, ch.section, ch.roll_no, t.batch_id as paper,
         ${paperName("t", "si")} as title, t.key ->> 'date' as date,
         coalesce(jsonb_array_length(t.key -> 'pages'), 1) as pages,
         (select count(*)::int from capture c
           where c.sheet_instance_id = si.id and c.superseded_by is null) as files,
         (select count(*)::int from item_result r join capture c on c.id = r.capture_id
           where c.sheet_instance_id = si.id and c.superseded_by is null) as n_results,
         a.n_flagged, a.n_candidate, a.n_right, a.n_scored, a.n_left_out,
         (select count(*)::int from item_result r join capture c on c.id = r.capture_id
           where c.sheet_instance_id = si.id and c.superseded_by is null and r.state = 'confirmed') as n_confirmed,
         (select count(*)::int from read_correction rc join capture c on c.id = rc.capture_id
           where c.sheet_instance_id = si.id and c.superseded_by is null) as n_corrected,
         (select count(*)::int from answer_standing s where s.sheet_instance_id = si.id and s.standing = 'engine') as n_engine,
         (select count(*)::int from answer_standing s where s.sheet_instance_id = si.id and s.standing = 'person') as n_person,
         (select count(*)::int from answer_standing s where s.sheet_instance_id = si.id and s.standing = 'waiting'
             and not exists (select 1 from answer_left_out x where x.item_result_id = s.item_result_id)) as n_waiting,
         coalesce(t.code, t.batch_id, t.key ->> 'title', si.qr_code) as worksheet
  from sheet_instance si
  join sheet_template t on t.id = si.sheet_template_id
  join child_now ch on ch.id = si.child_id, lateral pii.read_child(si.child_id, ${actor}) p
  cross join lateral (
    -- a question left out of the marks (ADR 0168) is in none of these counts but its own
    select count(*) filter (where r.state = 'candidate' and r.status in ('unreadable', 'needs_teacher') and lo.item_result_id is null)::int as n_flagged,
           count(*) filter (where r.state = 'candidate' and lo.item_result_id is null)::int as n_candidate,
           count(*) filter (where r.status = 'correct' and lo.item_result_id is null)::int as n_right,
           count(*) filter (where r.status in ('correct', 'wrong', 'blank') and lo.item_result_id is null)::int as n_scored,
           count(*) filter (where lo.item_result_id is not null)::int as n_left_out
    from item_result r join capture c on c.id = r.capture_id left join answer_left_out lo on lo.item_result_id = r.id
    where c.sheet_instance_id = si.id and c.superseded_by is null
  ) a
  where ${where}
  order by t.key ->> 'date' desc nulls last, p.first_name`;

// Every paper that has been read. Names come through pii.read_child, which logs who asked
// (rule 6) — a queue of papers is still a list of children.
export async function papersToApprove(actor: string, me: Who): Promise<PaperRow[]> {
  const rows = await paperRows(
    // a voided copy is no paper of the class's (the Assessments list leaves it out too): its answers wait for no one
    sql`exists (select 1 from capture c where c.sheet_instance_id = si.id and c.superseded_by is null)
        and si.print_status <> 'void' and ${seesSheet(me, sql`si.id`)}`,
    actor,
  );
  // each paper opens its own screen under Assessments (the paper, `/children/assessments/[key]/[roll]`)
  const screens = await paperScreensOf(rows.map((r) => r.id), me);
  return rows.map((r) => ({ ...r, screen: screens.get(r.id) ?? null }));
}

export async function paperHeader(id: string, actor: string): Promise<PaperRow | undefined> {
  const rows = await paperRows(sql`si.id = ${id}::uuid`, actor);
  return rows[0];
}

// Every read paper of the child this one belongs to, oldest first (the order of the child's page),
// so a person checking one child steps from paper to paper without going back to a list.
export async function sameChildPapers(id: string): Promise<{ id: string }[]> {
  return sql<{ id: string }[]>`
    select si.id from sheet_instance si join sheet_template t on t.id = si.sheet_template_id
    where si.child_id = (select child_id from sheet_instance where id = ${id}::uuid)
      and exists (select 1 from capture c join item_result r on r.capture_id = c.id
                  where c.sheet_instance_id = si.id and c.superseded_by is null)
    order by t.key ->> 'date', si.created_at`;
}

export type CaptureAnswer = {
  id: string;
  /** The skill the question tests, by the name every other page gives it; null on a question no skill holds. */
  set_name: string | null;
  capture_id: string;
  /** the question and the box of it this answer is (`item_id`, `rid`); `paperAnswers` only */
  item_id?: string;
  rid?: string;
  slot: string;
  n: number | null;
  page: number;
  // the page of its copy's file the photograph is: the paper's page, unless the copy starts part-way
  file_page: number;
  question: string;
  /** what this one box asks, as printed beside it ("8 × 438 =", "6 × 5 =", else the question's words); `paperAnswers` only */
  asks?: string | null;
  /** a letter for each box of a question with several ("a" to "d"), null for a question with one; `paperAnswers` only */
  step?: string | null;
  // which of its question's answers this is ("answer 2 of 2 · exact"), null where the question asks for one
  part: string | null;
  kind: string;
  rung_code: string;
  skill_code: string;
  // what a mistake on it is named for (`mistakeName`): its operation, else the skill each mistake was charged to
  op: string | null;
  mistake_skills: Record<string, string> | null;
  answer: string | null;
  read: string | null;
  answer_state: string | null;
  // Why this answer reached a person, in the reader's own words — "3 numbers in the region for 2
  // answers", "under the confidence floor". A teacher looking at eighteen crops needs to know
  // which of them are her judgement to make and which are the engine admitting it could not see.
  why: string | null;
  confidence: number | null;
  box: number[] | null;
  status: string;
  state: string;
  working_shown: string;
  misconception_codes: string[];
  human_read: string | null;
  corrected_by: string | null;
  // What the reader thinks it saw where it would not stand behind a reading, and — ADR 0032 — who said
  // so: the first reader below its floor, or the second reader shown this child's own answers.
  guess: string | null;
  guess_by: string | null;
  // ADR 0091: where the box reader guessed, what the second reader read when it did not agree ("" for nothing).
  second_read: string | null;
  /** Left out of the marks (ADR 0168): which box, why, the educator's words, who, when; null when it counts. */
  left_out: { label: string; why: string; words: string; by: string | null; staff_id: string | null; at: string } | null;
  /** the `rid`s of this question's other boxes, never its answer box `ans`: what the dialog offers to leave out with it */
  sisters: string[];
};

// A wrong or a blank the engine read but may not settle alone (ADR 0029): a reading for a person to
// confirm or correct, never a Right/Wrong judgement — the engine marks it once the reading is a person's.
// Held (ADR 0029) until a person has said what the child wrote. After that the reading is theirs, and an
// answer code still cannot mark (an explanation has no key) waits for their Right or Wrong: keeping it held
// hid those buttons, so typing the child's words again and again never settled it (2026-09-22).
export const held = (a: Pick<CaptureAnswer, "why" | "human_read">) =>
  a.human_read === null && (a.why ?? "").includes("a person checks every");

/** What is stored of one answer, as a page that shows it was drawn from: its status and the newest word a person has said of what is
 *  written. A page sends it back with a save, and the save is refused where it no longer matches: another person has been here since
 *  (ADR 0137; a stale page never writes over a newer word). */
export const shownOf = (a: { status: string; working_shown: string; human_read: string | null; corrected_by: string | null }) =>
  `${a.status}|${a.working_shown}|${a.human_read ?? "\u2205"}|${a.corrected_by ?? ""}`; // working: Wrong and Wrong-with-working differ

// Every answer on one paper, in the order they sit on the page — which is the order a teacher
// reads them in, with the photograph beside them.
export async function paperAnswers(id: string): Promise<CaptureAnswer[]> {
  return sql<CaptureAnswer[]>`
    select r.id, r.capture_id, r.item_id::text as item_id, r.rid, result_slot(i.item_key, r.raw_read::jsonb) as slot,
           nullif(regexp_replace(result_slot(i.item_key, r.raw_read::jsonb), '[^0-9]', '', 'g'), '')::int as n,
           coalesce((r.raw_read::jsonb ->> 'page')::int, (i.spec ->> 'page')::int, 1) as page,
           coalesce((r.raw_read::jsonb ->> 'file_page')::int, (r.raw_read::jsonb ->> 'page')::int, (i.spec ->> 'page')::int, 1) as file_page,
           coalesce(i.spec ->> 'question', i.stem) as question, result_part(i.responses, r.rid) as part,
           regexp_replace(coalesce(nullif(result_response(i.responses, r.rid) ->> 'label', ''), i.spec ->> 'question', i.spec ->> 'text',
             case when i.spec ? 'a' and i.spec ? 'b' and i.spec ? 'op' then concat_ws(' ', i.spec ->> 'a', i.spec ->> 'op', i.spec ->> 'b', '=') end,
             nullif(i.stem, '')), '\s*□\s*$', '') as asks,
           case when jsonb_array_length(i.responses) > 1 then chr(96 + result_order(i.responses, r.rid)) end as step,
           coalesce(i.spec ->> 'kind', 'bare') as kind, i.rung_code, i.skill_codes[1] as skill_code,
           (select ss.name from skill ss where ss.tenant_id = i.tenant_id and ss.code = i.skill_set_code) as set_name,
           operation_sign(i.spec ->> 'op') as op, i.mistake_skills,
           coalesce(i.spec ->> 'answer', result_response(i.responses, r.rid) ->> 'answer') as answer,
           nullif(r.raw_read::jsonb ->> 'child_answer', '') as read,
           r.raw_read::jsonb ->> 'answer_state' as answer_state,
           nullif(r.raw_read::jsonb ->> 'why', '') as why,
           nullif(r.raw_read::jsonb ->> 'guess_by', '') as guess_by,
           r.raw_read::jsonb ->> 'second_read' as second_read,
           (r.raw_read::jsonb ->> 'confidence')::numeric as confidence,
           ${ownBox()} as box,
           r.status, r.state, r.working_shown, r.misconception_codes,
           k.human_read, k.by as corrected_by,
           nullif(r.raw_read::jsonb ->> 'guess', '') as guess,
           case when lo.item_result_id is null then null
                else jsonb_build_object('label', lo.label, 'why', lo.why, 'words', lo.words, 'by', lo.by,
                                        'staff_id', lo.staff_id::text, 'at', lo.at) end as left_out,
           coalesce((select array_agg(o.rid order by o.rid) from item_result o
                     where o.capture_id = r.capture_id and o.item_id = r.item_id and o.id <> r.id and o.rid <> 'ans'), '{}') as sisters
    from item_result r
    join capture c on c.id = r.capture_id
    join item i on i.id = r.item_id
    left join answer_left_out lo on lo.item_result_id = r.id
    left join lateral ${lastWord()} k on true
    where c.sheet_instance_id = ${id}::uuid and c.superseded_by is null
    order by page, n, slot, result_order(i.responses, r.rid)`;
}

// ---- the queue: every answer the engine is unsure of, one at a time (goals/s4-validation-queue.yaml).
//
// Waiting means what `engine read waiting` means — a live reading the engine could not settle — so the
// count on the screen is the engine's own. One answer the engine WAS sure of on each paper is mixed in
// as a spot-check: the smallest md5 of its id, so it is the same one every time and needs no row of
// its own; it leaves the queue once a person has looked at it.

// `paper_id` is the child's copy, `scan` the folder of the file it was cut from, `roll_no` and `code` the child's roll number
// and the code printed on their paper: names stay in `pii` (rule 6), so a list of children is by roll number.
// `assessment` is the assessment the paper is a copy of (its key, as the Assessments page makes it) and `captured` the day its
// scan came in: the queue runs one assessment at a time, the one that has waited longest first.
export type QueueEntry = {
  id: string;
  spot: boolean;
  paper_id: string;
  scan: string;
  roll_no: string;
  code: string;
  assessment: string;
  captured: string;
};

// How the reader is doing, from every check people have made (ADR 0032) — the same numbers as
// `engine read report`: an answer counts once a person typed its reading or signed it off unchanged, and only one the
// reader was handed (`never_read`: a tick, a sentence or a sign is a person's to read, no measure of the reader).
// A kind's standing — its newest checks the reader stood behind, how many were right, whether that is trust, and the right
// checks still needed (`to_trust`) — is the database's one rule, `kind_trust`, which the engine marks by too.
export type ReaderKind = {
  fmt: string;
  checked: number;
  right: number;
  gave_up: number;
  window_n: number;
  window_right: number;
  trusted: boolean;
  to_trust: number;
};
// One row per day papers were read: how often the reader matched the people who checked that day's answers.
export type ReaderDay = {
  day: string;
  checked: number;
  stood_behind: number;
  right: number;
  gave_up: number;
};
// One row per band of the reader's own confidence: of the checked answers it read that surely, how many were what the
// person said — its reading where it stood behind one, its guess where it did not. What says where the floor can sit.
export type ReaderBand = { lo: number; hi: number; n: number; right: number };
export type ReaderReport = {
  checked: number;
  stood_behind: number;
  right: number;
  gave_up: number;
  guess_right: number;
  kinds: ReaderKind[];
  days: ReaderDay[];
  bands: ReaderBand[];
  floor: number;
  window: number;
  bar: number;
};

export async function readerReport(): Promise<ReaderReport> {
  const [gate] = await sql<{ bar: number; window: number }[]>`
    select coalesce((select value::numeric from config where key = 'marking.agreement_gate'), 0.95)::float as bar,
           coalesce((select value::numeric from config where key = 'marking.agreement_window'), 50)::int as window`;
  // `answer_checked` is the one definition of a checked answer and its label (goals/s19-validation-teaches.yaml); a kind
  // the reader stood behind no reading of has no `kind_trust` row, and the whole window to go
  const rows = await sql<(ReaderKind & { stood_behind: number; guess_right: number })[]>`
    with scored as (
      select tenant_id, fmt, stood, reader_right as is_right,
             label <> '' and regexp_replace(lower(guess), '[[:space:],]', '', 'g') = regexp_replace(lower(label), '[[:space:],]', '', 'g') as guess_right
      from answer_checked where not never_read)
    select s.fmt, count(*)::int as checked,
           count(*) filter (where s.stood)::int as stood_behind,
           count(*) filter (where s.stood and s.is_right)::int as right,
           count(*) filter (where not s.stood)::int as gave_up,
           count(*) filter (where not s.stood and s.guess_right)::int as guess_right,
           coalesce(max(t.n), 0)::int as window_n,
           coalesce(max(t."right"), 0)::int as window_right,
           coalesce(bool_or(t.trusted), false) as trusted,
           coalesce(max(t.checks_to_trust), ${gate.window})::int as to_trust
    from scored s left join kind_trust t on t.tenant_id = s.tenant_id and t.fmt = s.fmt
    group by s.fmt order by s.fmt`;
  const days = await sql<ReaderDay[]>`
    select read_on::text as day, count(*)::int as checked,
           count(*) filter (where stood)::int as stood_behind,
           count(*) filter (where stood and reader_right)::int as right,
           count(*) filter (where not stood)::int as gave_up
    from answer_checked where not never_read group by read_on order by read_on desc`;
  const bands = await sql<ReaderBand[]>`
    with said as (
      select confidence,
             regexp_replace(lower(case when stood then reading else guess end), '[[:space:],]', '', 'g') as said,
             regexp_replace(lower(label), '[[:space:],]', '', 'g') as label
      from answer_checked where label <> '' and not never_read)
    select b.lo, b.hi, count(*)::int as n, count(*) filter (where s.said = s.label)::int as right
    from said s join (values (0, 50), (50, 70), (70, 80), (80, 85), (85, 90), (90, 95), (95, 101)) b(lo, hi)
      on s.confidence >= b.lo and s.confidence < b.hi
    where s.said <> ''
    group by b.lo, b.hi order by b.lo`;
  const [floor] = await sql<
    { floor: number }[]
  >`select coalesce((select value::numeric from config where key = 'read.auto_confirm_above'), 0.9)::float * 100 as floor`;
  const sum = (k: keyof (typeof rows)[number]) => rows.reduce((n, r) => n + Number(r[k]), 0);
  return {
    checked: sum("checked"),
    stood_behind: sum("stood_behind"),
    right: sum("right"),
    gave_up: sum("gave_up"),
    guess_right: sum("guess_right"),
    window: gate.window,
    bar: gate.bar,
    kinds: rows,
    days,
    bands,
    floor: floor.floor,
  };
}

/** Every answer waiting for a person, of the papers this person sees (`staff_sees`, goals/own_who_sees_answers.yaml): the
 *  Check answers list, and every count of it (the menu, What needs doing, Assessments). */
export async function checkQueue(me: Who): Promise<QueueEntry[]> {
  return sql<QueueEntry[]>`
    with live as (
      select r.id, r.rid, r.status, r.state, r.raw_read, r.item_id, c.sheet_instance_id, c.path, c.created_at as captured
      from item_result r join capture c on c.id = r.capture_id
      join sheet_instance vs on vs.id = c.sheet_instance_id and vs.print_status <> 'void' -- a voided copy's answers wait for no one
      where c.superseded_by is null
    ),
    spot as (
      select distinct on (l.sheet_instance_id) l.id, l.state
      from live l
      where l.status in ('correct', 'wrong', 'blank') and l.raw_read::jsonb ->> 'answer_state' = 'written'
        and not exists (select 1 from answer_left_out x where x.item_result_id = l.id)
      order by l.sheet_instance_id, md5(l.id::text)
    ),
    q as (
      select l.id, false as spot from live l where l.status in ('unreadable', 'needs_teacher')
        and not exists (select 1 from answer_left_out x where x.item_result_id = l.id) -- a left-out answer that waits is not queued (ADR 0168)
      union all
      select s.id, true from spot s
      where s.state = 'candidate' and not exists (select 1 from read_correction rc where rc.item_result_id = s.id)
    ),
    seen as materialized (  -- the reach rule asked once per paper that has an answer waiting, not once per answer
      select p.id from (select distinct l.sheet_instance_id as id from q join live l on l.id = q.id) p
      where ${seesSheet(me, sql`p.id`)}
    )
    select q.id, q.spot, si.id as paper_id, regexp_replace(l.path, '/[^/]*$', '') as scan, ch.roll_no, si.qr_code as code,
           (select concat_ws('~', coalesce(si.kind, 'earlier'), coalesce(si.section, ch.section, ''), coalesce(${weekSql("si", "t")}, ''),
                             coalesce(${setKeySql("si", "t")}, ''))) as assessment,
           l.captured::text as captured from q
    join live l on l.id = q.id
    join item i on i.id = l.item_id
    join sheet_instance si on si.id = l.sheet_instance_id
    join sheet_template t on t.id = si.sheet_template_id
    join child_now ch on ch.id = si.child_id
    where si.id in (select id from seen)
    -- one assessment at a time, the one waiting longest first, its papers in roll order (Nimish, 26 Oct 2026: "everyone
    -- checks the assessment by the last upload that they do")
    order by min(l.captured) over (partition by coalesce(si.kind, 'earlier'), coalesce(si.section, ch.section), ${weekSql("si", "t")}, ${setKeySql("si", "t")}),
             coalesce(si.kind, 'earlier'), coalesce(si.section, ch.section), ${weekSql("si", "t")}, ${setKeySql("si", "t")},
             roll_order(ch.roll_no), ch.roll_no, si.id, coalesce((l.raw_read::jsonb ->> 'page')::int, (i.spec ->> 'page')::int, 1),
             nullif(regexp_replace(result_slot(i.item_key, l.raw_read::jsonb), '[^0-9]', '', 'g'), '')::int, i.item_key,
             result_order(i.responses, l.rid)`;
}
