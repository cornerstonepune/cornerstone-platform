import { sql } from "./db";
import { seesSheet, type Who } from "./reach";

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

/** Which assessment a paper is one of, apart from its kind, class and week (goals/ui5-assessments-readable.yaml): a skill set
 *  or worksheet; none for a class's home assessments and chosen papers, which its class, week and kind already name. One
 *  definition, for the list of assessments and for the queue of answers to check. `si` and `t` are the query's aliases. */
/** A paper's week as people name it (CP-27: the column holds the week's Monday): its ISO label, "2026-W40", or an old
 *  paper's own label ("Sep W1"), which stays in its key with no date. */
export const weekSql = (si: string, t: string) => sql`
  coalesce(to_char(coalesce(${sql(si)}.week, ${sql(t)}.week), 'IYYY-"W"IW'), ${sql(si)}.key ->> 'week', ${sql(t)}.key ->> 'week')`;

/** A `week` column's ISO label ("2026-W40"), to compare with a week as a page names it. */
export const weekOf = (alias: string) => sql`to_char(${sql(alias)}.week, 'IYYY-"W"IW')`;

export const setKeySql = (si: string, t: string) => sql`
  case when coalesce(${sql(si)}.kind, 'earlier') in ('focus', 'custom') then null
       when ${sql(t)}.skill_set_code is null and ${sql(si)}.key ? 'areas' then 'areas:' || (${sql(si)}.key -> 'areas')::text
       else coalesce(${sql(t)}.skill_set_code, ${sql(t)}.id::text) end`;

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

/** The papers themselves, each with its stage and counts, before any filter. Void papers are left out. A function, not
 *  a constant: `sql` is touched only when data is asked for (lib/db.ts), never when the page is imported to build. */
export const papersCte = () => sql`
  -- the answers left out of the marks (ADR 0168), worked out once for the query: asked per paper, the view was rebuilt for
  -- every answer of every paper read (live, 10 Dec 2026: ~0.8 s of every Assessments list, more when the database is busy)
  left_out_now as materialized (select distinct item_result_id from answer_left_out),
  papers_raw as (
    select si.id, si.tenant_id, si.qr_code as qr, coalesce(si.kind, 'earlier') as kind, si.child_id, ch.roll_no, t.difficulty as level,
           -- a child's copy is at the child's grade, a spare at its class's (class_band, the one rule), and only a paper
           -- given to no class at its worksheet's (goals/ux2-one-count-one-thing.yaml)
           coalesce(si.section, ch.section) as section, coalesce(ch.band, cls.band, t.band) as band, cls.band as class_band,
           ${weekSql("si", "t")} as week,
           si.child_id is null and si.section is not null and not a.read as spare,
           coalesce(t.key ->> 'date', si.created_at::date::text) as day, si.created_at,
           coalesce(ss.name || coalesce(' · ' || t.difficulty, ''), t.key ->> 'title', drawn.title, t.code, t.batch_id,
                    si.qr_code) as title,
           case when not a.read and si.kind = 'focus' and exists (
                  select 1 from sheet_instance n where n.kind = 'focus' and n.child_id = si.child_id
                    and n.week = si.week and n.created_at > si.created_at and n.print_status <> 'void') then 'replaced'
                when not a.read then case when si.print_status = 'new' then 'made' else 'printed' end
                when a.n - a.left_out = 0 or a.waiting > 0 then 'scanned'
                when a.candidate > 0 then 'checked'
                else 'signed off' end as stage,
           a.waiting, a.right, a.scored, a.blank, a.left_out, a.n as answers,
           -- not back, and the educator's newest word on it is "away": held for later (w2_print/given.py)
           not a.read and coalesce(ab.away, false) as away,
           -- one assessment (goals/ui5-assessments-readable.yaml): a kind of paper given to a class in a week on one
           -- skill set (each child a worksheet of its own, the same skill) or on one worksheet; a class's home
           -- assessments and chosen papers for a week are one assessment, each child's drawn for them
           -- a class paper made in the maker is drawn for each child on a worksheet of its own: it is one assessment by
           -- its skills and levels, which every child's copy names (goals/ux5-papers-grouped.yaml) — it was a row a child
           ${setKeySql("si", "t")} as set_key, t.source = 'focus' and si.child_id is not null as drawn,
           coalesce(ss.name, t.key ->> 'title', drawn.title, t.code, t.batch_id, si.qr_code) as set_name,
           -- the subject of its questions' topics (one of them, by code, where a paper spans two)
           tk.subject_code,
           -- the topics its questions are on, and the skills' names: its skill set's, or each of its questions' own
           coalesce(tk.topics, '{}'::text[]) as topics, coalesce(tk.skill_names, '{}'::text[]) as skill_names
    from sheet_instance si
    join sheet_template t on t.id = si.sheet_template_id
    left join child_now ch on ch.id = si.child_id
    left join (select k.tenant_id, k.section, class_band(k.tenant_id, k.section) as band
               from (select distinct tenant_id, section from child_now where active) k) cls
      on cls.tenant_id = si.tenant_id and cls.section = coalesce(si.section, ch.section)
    left join skill ss on ss.tenant_id = t.tenant_id and ss.code = t.skill_set_code
    -- the newest word on each paper stands: away, or back (read once, not once a paper)
    left join (select distinct on (request ->> 'qr') request ->> 'qr' as qr, (request ->> 'away')::boolean as away
               from flow_run where flow = 'absent' order by request ->> 'qr', started_at desc, id desc) ab on ab.qr = si.qr_code
    -- a paper drawn for one child (a home assessment, a paper an educator chose) names no skill set of its own: its
    -- title is its questions' skill sets and levels, in the order they stand on the page
    -- (the condition sits inside, so a paper with a skill set never reads its questions: on the join it was read for all)
    left join lateral (
      select string_agg(x.name || ' · ' || x.difficulty, ' + ' order by x.first) as title
      from (select s.name, i.difficulty, min(o.n) as first
            from unnest(t.item_ids) with ordinality o(id, n)
            join item i on i.id = o.id
            join skill s on s.tenant_id = i.tenant_id and s.code = i.skill_set_code
            where ss.name is null
            group by s.name, i.difficulty) x
    ) drawn on true
    cross join lateral (
      select exists (select 1 from capture k where k.sheet_instance_id = si.id and k.superseded_by is null) as read,
             count(r.id)::int as n,
             count(*) filter (where r.status in ('unreadable', 'needs_teacher') and lo.item_result_id is null)::int as waiting,
             count(*) filter (where r.state = 'candidate' and lo.item_result_id is null)::int as candidate,
             count(*) filter (where r.status = 'correct' and lo.item_result_id is null)::int as right,
             count(*) filter (where r.status in ('correct', 'wrong', 'blank') and lo.item_result_id is null)::int as scored,
             count(*) filter (where r.status = 'blank' and lo.item_result_id is null)::int as blank,
             count(*) filter (where lo.item_result_id is not null)::int as left_out
      from capture k join item_result r on r.capture_id = k.id left join left_out_now lo on lo.item_result_id = r.id
      where k.sheet_instance_id = si.id and k.superseded_by is null
    ) a
    cross join lateral (
      select array_agg(distinct s.topic_code) filter (where s.topic_code is not null) as topics, array_agg(distinct s.name) as skill_names,
             min(tp.subject_code) as subject_code
      -- its questions' skill sets first, then the skills by them: one lookup for topics, names and subject, and only the
      -- paper's own skills are read, never every skill there is (ADR 0134)
      from (select array_agg(distinct i.skill_set_code) as codes from item i where i.id = any(t.item_ids)) x
      join skill s on s.tenant_id = t.tenant_id and (s.code = t.skill_set_code or s.code = any(x.codes))
      left join topic tp on tp.tenant_id = s.tenant_id and tp.code = s.topic_code
    ) tk
    where si.print_status <> 'void'
  ),
  -- an extra copy: a child's copy of an assessment never handed back, beside another copy of the same assessment that is
  -- read. A second batch of the same class's papers (the pack made twice) gives every child a second sheet; the read
  -- one is the child's copy and this is said apart, never counted as a second child (goals/dup_answers_listed_twice.yaml)
  papers as (
    select r.*, r.set_key is not null and r.child_id is not null and r.stage in ('made', 'printed')
           and exists (select 1 from papers_raw o
                       where o.id <> r.id and o.child_id = r.child_id and o.kind = r.kind and o.section is not distinct from r.section
                         and o.week is not distinct from r.week and o.set_key = r.set_key
                         and o.stage in ('scanned', 'checked', 'signed off')) as extra
    from papers_raw r
  )`;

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
    with ${papersCte()},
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
    with ${papersCte()}
    -- the lowest grade of its copies, by the grades' order (grade_ord), never as text
    select kind, section, coalesce((array_agg(class_band order by grade_ord(tenant_id, class_band)) filter (where class_band is not null))[1],
                                   (array_agg(band order by grade_ord(tenant_id, band)))[1]) as band, week, set_key as set, min(set_name) as title,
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
