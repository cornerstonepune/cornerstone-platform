import { sql } from "./db";
import { seesSheet, type Who } from "./reach";
import { paperRows, setKeyExpr, weekExpr, weekLabelOf, type PaperScope } from "./papers-cte";

// The papers themselves and the expressions they share, written in lib/papers-cte.ts (this file is at its size ceiling)
export const papersCte = paperRows;
export const weekSql = weekExpr;
export const weekOf = weekLabelOf;
export const setKeySql = setKeyExpr;

// Papers (goals/u9-papers.yaml): every paper, made to signed off, in one list. Nimish, 2026-09-30: "one list of papers
// with the right filtration and all, and a good view". Where each answer stands is the engine's (item_result, and the
// same rule as `answer_standing`); this only counts it per paper.

// `replaced`: a home assessment made again the same week, never read — the newest is the week's
// (goals/home-assessment-remake.yaml); one that comes back is read, and stands where its answers stand
export const STAGES = ["made", "printed", "scanned", "checked", "signed off", "replaced"] as const;
export type Stage = (typeof STAGES)[number];

/** Each stage said as the work it waits for (goals/ui2-assessments.yaml); the stored names stay the filter's values. */
export const STAGE_WORDS: Record<Stage, string> = {
  made: "to approve",
  printed: "with the children",
  scanned: "to check",
  checked: "to sign off",
  "signed off": "done",
  replaced: "replaced by a newer one",
};

/** A paper as a person names it, as the list below names it: the skill and level it tests, else the school's own title;
 *  a home assessment, each area at its own level, by its kind; a worksheet's code only where nothing else names it
 *  (goals/ux8b-papers-named.yaml). `t` is the query's alias for the paper's `sheet_template`. */
export const paperName = (t: string) => sql`
  coalesce((select s.name || ' · ' || ${sql(t)}.difficulty from skill s
             where s.tenant_id = ${sql(t)}.tenant_id and s.code = ${sql(t)}.skill_set_code),
           ${sql(t)}.key ->> 'title',
           case when ${sql(t)}.source = 'focus' then 'Home assessment' end,
           ${sql(t)}.code)`;

/** A paper's kind in the school's words; `earlier` is a paper sat before our QR sheets, which has no kind. */
export const KIND_WORDS: Record<string, string> = {
  practice: "Class practice",
  assessment: "Class assessment",
  evaluation: "Evaluation",
  focus: "Home assessment",
  custom: "Chosen paper",
  earlier: "Earlier paper",
};

/** The group of papers whose questions are on no topic: `PaperFilter.topic` takes it like any topic's code. */
export const NO_TOPIC = "~none";

/** `topic`: papers on a taught topic's skills; `set`: one assessment's copies (`AssessmentRow.set`). */
export type PaperFilter = {
  class?: string;
  child?: string;
  kind?: string;
  week?: string;
  stage?: string;
  topic?: string;
  set?: string;
  /** A subject's code (`subject.code`): the papers whose skills are in it. */
  subject?: string;
  /** Words in the assessment's name. */
  q?: string;
};

export type PaperListRow = {
  id: string;
  qr: string;
  kind: string;
  /** Its skill and level, or a whole paper's title. */
  title: string;
  section: string | null;
  /** The grade the paper is for: its child's; a spare's, its class's; a paper given to no class, its worksheet's. */
  band: string | null;
  child_id: string | null;
  child: string | null;
  roll_no: string | null;
  /** How hard the copy is: its worksheet's level; none for a paper drawn from several. */
  level: string | null;
  /** The assessment it is a copy of (`AssessmentRow.set`). */
  set: string | null;
  /** A class's spare copy, not yet written on: it goes with its class's pack and waits for no one of its own. */
  spare: boolean;
  week: string | null;
  stage: Stage;
  /** Answers the reader could not settle, waiting for a person. */
  waiting: number;
  right: number;
  scored: number;
  /** Of `scored`, the answers left blank. */
  blank: number;
  /** Answers whose question is left out of the marks (ADR 0168): in none of the counts above. */
  left_out: number;
  /** Answers the reader found on it; none while a scan is in but not yet read. */
  answers: number;
  /** Its questions were chosen for this child (a template of its own, not a library worksheet): it may be edited before print. */
  drawn: boolean;
  /** A copy never handed back beside another copy of the same child's, which is read: said apart, not a second child. */
  extra: boolean;
};

const LIMIT = 300;

/** The part of a filter the papers can be narrowed by before they are worked out (lib/papers-cte.ts `PaperScope`). */
const scopeOf = (f: PaperFilter): PaperScope => ({ class: f.class, week: f.week, kind: f.kind, child: f.child });

/** A group of papers' signature, as `sigOf` (lib/assessment-steps.ts) writes it: the eight facts its next step is read from
 *  (the second is 2 where every printed copy is held away), so a stage can be chosen in the database. Used inside the
 *  grouped query over `papers`. */
export const sigSql = () => sql`
  concat((count(*) filter (where stage = 'made' and not spare and not extra) > 0)::int,
         case when count(*) filter (where stage = 'printed' and not spare and not extra and not away) > 0 then 1
              when count(*) filter (where stage = 'printed' and not spare and not extra) > 0 then 2 else 0 end,
         (count(*) filter (where stage = 'scanned') > 0)::int,
         (count(*) filter (where stage = 'checked') > 0)::int,
         (count(*) filter (where stage = 'signed off') > 0)::int,
         (count(*) filter (where stage = 'scanned' and answers = 0) > 0)::int,
         (coalesce(sum(waiting), 0) > 0)::int,
         (kind = 'focus')::int)`;

/** Every filter but the stage: the stage counts are counted across stages. Only the papers a person sees (`staff_sees`). */
export const narrowed = (f: PaperFilter, me: Who) => sql`
  ${seesSheet(me, sql`id`)}
  and (${f.class ?? null}::text is null or section = ${f.class ?? null})
  and (${f.child ?? null}::uuid is null or child_id = ${f.child ?? null}::uuid)
  and (${f.kind ?? null}::text is null or kind = ${f.kind ?? null})
  and (${f.week ?? null}::text is null or week = ${f.week ?? null})
  and (${f.topic ?? null}::text is null or ${f.topic ?? null} = any(topics) or (${f.topic ?? null} = ${NO_TOPIC} and cardinality(topics) = 0))
  and (${f.set ?? null}::text is null or set_key = ${f.set ?? null})
  and (${f.subject ?? null}::text is null or subject_code = ${f.subject ?? null})
  and (${f.q ?? null}::text is null or position(lower(${f.q ?? ""}) in lower(set_name)) > 0)`;

/** The papers a filter leaves (at most 300) — newest first, or an assessment's copies in roll order, its spares last
 *  (goals/ux5-papers-grouped.yaml) — with each child's name read once, through pii.read_child, which logs who asked. */
export async function paperList(
  f: PaperFilter,
  actor: string,
  me: Who,
  order: "newest" | "roll" = "newest",
): Promise<{ rows: PaperListRow[]; more: boolean }> {
  const stage = f.stage && (STAGES as readonly string[]).includes(f.stage) ? f.stage : null;
  const by =
    order === "roll" ? sql`roll_no is null, roll_order(roll_no), roll_no, qr` : sql`day desc nulls last, created_at desc, section, qr`;
  const rows = await sql<(PaperListRow & { name: string | null })[]>`
    with ${papersCte(scopeOf(f))},
    shown as (
      select * from papers where ${narrowed(f, me)} and (${stage}::text is null or stage = ${stage})
      order by ${by}
      limit ${LIMIT + 1}
    ),
    names as (
      select c.id, n.first_name from child_now c, lateral pii.read_child(c.id, ${actor}) n
      where c.id in (select child_id from shown where child_id is not null)
    )
    select s.id, s.qr, s.kind, s.title, s.section, s.band, s.child_id, names.first_name as child, s.roll_no, s.level,
           s.set_key as set, s.spare, s.extra, s.drawn, s.week, s.stage, s.waiting, s.right, s.scored, s.blank, s.left_out, s.answers
    from shown s left join names on names.id = s.child_id
    order by ${order === "roll" ? sql`s.roll_no is null, roll_order(s.roll_no), s.roll_no, s.qr` : sql`s.day desc nulls last, s.created_at desc, s.section, s.qr`}`;
  return { rows: rows.slice(0, LIMIT), more: rows.length > LIMIT };
}

/** Every class and week a filter can take, among the papers a person sees. */
export async function paperFilters(me: Who): Promise<{ options: { classes: string[]; weeks: string[] } }> {
  const [classes, weeks] = await Promise.all([
    sql<{ section: string }[]>`
      select distinct coalesce(si.section, c.section) as section from sheet_instance si
      left join child_now c on c.id = si.child_id
      where si.print_status <> 'void' and coalesce(si.section, c.section) is not null
        and ${seesSheet(me, sql`si.id`)} order by 1`,
    sql<{ week: string }[]>`
      select week from (select distinct ${weekSql("si", "t")} as week from sheet_instance si
                        join sheet_template t on t.id = si.sheet_template_id where si.print_status <> 'void') w
      where week is not null order by week desc`,
  ]);
  return {
    options: {
      classes: classes.map((c) => c.section),
      weeks: weeks.map((w) => w.week),
    },
  };
}

export type AssessmentRow = {
  kind: string;
  section: string | null;
  band: string | null;
  week: string | null;
  /** Its skill set or worksheet, which opens its copies; none for a class's home assessments, which the class, week and
   *  kind already name. */
  set: string | null;
  title: string;
  /** The name printed at the top of its papers, where every copy carries the same one. */
  ownTitle?: string | null;
  /** The code of its subject (`subject.code`), where its questions' topics name one. */
  subject: string | null;
  /** Its children's copies' paper codes, to list the files read against it; allQrs adds spares and extras. */
  qrs: string[]; allQrs?: string[];
  /** Its children's copies; its spares, not yet written on, apart: they go with the pack. */
  copies: number;
  spares: number;
  /** Its children's second copies, never handed back, beside a copy that is read. */
  extras: number;
  /** Its copies at each stage. */
  by: Record<Stage, number>;
  /** Of its printed copies, those an educator said are away, held for later: not waited for once another copy is back. */
  away: number;
  waiting: number;
  right: number;
  scored: number;
  /** Answers left out of its marks (ADR 0168), across all its copies. */
  left_out: number;
  /** Its copies in, with no answer found on them yet. */
  unread: number;
  /** The day it was made (the newest of its copies). */
  day: string | null;
  /** The levels its copies are at: one where every child has the same. */
  levels: string[];
  /** The first of its copies waiting to be signed off, where its row's action opens. */
  signId: string | null;
  /** The roll number of the first of its children's copies (by roll) with answers waiting for a person. */
  judgeRoll: string | null;
  /** That copy's paper code, where another paper of the assessment has the same roll number: its address names the copy. */
  judgeCopy: string | null;
  /** The codes of the topics its questions are on, and the names of their skills. */
  topics: string[];
  skills: string[];
  /** The roll number of its one child, where it is one child's alone. */
  roll: string | null;
};

/** The assessments a filter leaves (goals/ui5-assessments-readable.yaml), newest first, at most 300: each a kind of
 *  paper given to a class in a week on one skill set or worksheet, or a class's home assessments for a week, with its
 *  copies counted by stage — a stage chosen keeps the copies at that stage — the answers waiting for a person, and its
 *  score across the copies that are checked. */
export async function assessmentList(
  f: PaperFilter,
  me: Who,
  /** One page of them, the way a topic's assessments are read: `sigs`, the next steps (`sigsFor`) the rows may stand at. */
  page?: { limit: number; offset: number; sigs?: string[] },
): Promise<{ rows: AssessmentRow[]; more: boolean; total: number }> {
  const stage = f.stage && (STAGES as readonly string[]).includes(f.stage) ? f.stage : null;
  const rows = await sql<
    (Omit<AssessmentRow, "topics" | "skills" | "roll"> & {
      topics: string[][];
      skills: string[][];
      rolls: string[];
      total: number;
    })[]
  >`
    with ${papersCte(scopeOf(f))}
    -- the lowest grade of its copies, by the grades' order (grade_ord), never as text
    select kind, section, coalesce((array_agg(class_band order by grade_ord(tenant_id, class_band)) filter (where class_band is not null))[1],
                                   (array_agg(band order by grade_ord(tenant_id, band)))[1]) as band, week, set_key as set, min(set_name) as title,
           -- the name printed at the top of the papers, where every copy carries the same one (ADR 0249)
           case when count(own_title) = count(*) and count(distinct own_title) = 1 then min(own_title) end as "ownTitle",
           min(subject_code) as subject, array_agg(qr) filter (where not spare and not extra) as qrs, array_agg(qr) as "allQrs",
           count(*) filter (where not spare and not extra)::int as copies, count(*) filter (where spare)::int as spares,
           count(*) filter (where extra)::int as extras,
           jsonb_build_object('made', count(*) filter (where stage = 'made' and not spare and not extra),
                              'printed', count(*) filter (where stage = 'printed' and not spare and not extra),
                              'scanned', count(*) filter (where stage = 'scanned'),
                              'checked', count(*) filter (where stage = 'checked'),
                              'signed off', count(*) filter (where stage = 'signed off'),
                              'replaced', count(*) filter (where stage = 'replaced')) as by,
           count(*) filter (where stage = 'printed' and away and not spare and not extra)::int as away,
           sum(waiting)::int as waiting, count(*) filter (where stage = 'scanned' and answers = 0)::int as unread, max(day) as day,
           coalesce(array_agg(distinct level) filter (where level is not null and not spare), '{}') as levels,
           (array_agg(id order by roll_order(roll_no), qr) filter (where stage = 'checked'))[1] as "signId",
           -- the first child's copy, by roll, with answers waiting for a person: where "answers to judge" opens
           (array_agg(roll_no order by roll_order(roll_no), roll_no, qr) filter (where waiting > 0 and roll_no is not null))[1] as "judgeRoll",
           (array_agg(qr order by roll_order(roll_no), roll_no, qr) filter (where waiting > 0 and roll_no is not null))[1] as "judgeCopy",
           coalesce(sum("right") filter (where stage in ('checked', 'signed off')), 0)::int as "right",
           coalesce(sum(scored) filter (where stage in ('checked', 'signed off')), 0)::int as scored,
           coalesce(sum(left_out), 0)::int as left_out,
           jsonb_agg(topics) as topics, jsonb_agg(skill_names) as skills,
           array_agg(roll_no) filter (where not spare and not extra and child_id is not null) as rolls,
           count(*) over ()::int as total
    from papers where ${narrowed(f, me)} and (${stage}::text is null or stage = ${stage})
    group by kind, section, week, set_key
    ${page?.sigs ? sql`having ${sigSql()} = any(${page.sigs}::text[])` : sql``}
    -- the newest week first, a paper with no week last; within a week the newest made
    order by week desc nulls last, max(day) desc nulls last, max(created_at) desc, section, min(set_name), kind, set_key
    limit ${page ? page.limit : LIMIT + 1} offset ${page ? page.offset : 0}`;
  const once = (lists: string[][]) => [...new Set(lists.flat())];
  const out: AssessmentRow[] = rows.map(({ topics, skills, rolls, ...a }) => ({
    ...a,
    topics: once(topics),
    skills: once(skills),
    judgeCopy: (rolls ?? []).filter((x) => x === a.judgeRoll).length > 1 ? a.judgeCopy : null,
    roll: a.copies === 1 && rolls?.length === 1 ? rolls[0] : null,
  }));
  const total = rows[0]?.total ?? 0;
  return page ? { rows: out, more: false, total } : { rows: out.slice(0, LIMIT), more: out.length > LIMIT, total };
}

/** The assessment a paper is one of, and how many of its children's papers are not yet signed off: when none are, the
 *  card's Results are complete (goals/chk_whose_paper.yaml). A spare, or a paper replaced by a newer one, is not waited for. */
export async function assessmentOf(id: string) {
  const [row] = await sql<
    {
      kind: string;
      section: string | null;
      week: string | null;
      set: string | null;
      left: number;
    }[]
  >`
    with ${papersCte()}
    select p.kind, p.section, p.week, p.set_key as set,
           (select count(*)::int from papers q
             where q.kind = p.kind and q.section is not distinct from p.section and q.week is not distinct from p.week
               and q.set_key is not distinct from p.set_key and q.child_id is not null
               and q.stage not in ('signed off', 'replaced')) as left
    from papers p where p.id = ${id}::uuid`;
  return row;
}
