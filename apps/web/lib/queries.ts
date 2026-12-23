import { cache } from "react";
import { rawSql, sql, TENANT_SLUG } from "./db";
import { EVERY_CLASS, inScope, type Scope } from "./scope";
import { seesSheet, type Who } from "./reach";
import { skillTaughtFor, skillTaughtIn } from "./taught";
import { paperName } from "./queries-papers";
import { ownBox } from "./own-box";
import { assessmentSkillHref } from "./skill-set-href";

/** A level's name, a row of `difficulty` (lib/levels.ts). */
export type Difficulty = string;

export type Band = { words: string; check: Record<string, unknown> };

/** The levels a skill defines, in the table's order (`levelsColumn`): most have all four, some fewer (1-digit −
 *  1-digit has no Hard). */
export const levelsOf = (s: { levels: Difficulty[] }) => s.levels;

/** `levels` of a skill set row `s`, for a query to select: its level rows (`skill_level`), in the table's order. A
 *  function, so importing this file never touches the database. */
export const levelsColumn = () => sql`coalesce((select array_agg(l.difficulty order by d.ord) from skill_level l
                                        join difficulty d on d.tenant_id = l.tenant_id and d.code = l.difficulty
                                        where l.tenant_id = s.tenant_id and l.skill_code = s.code), '{}') as levels`;

/** The grade a skill's level belongs to: one grade each, its row's (`skill_level.grade`), else the skill's own. */
export const gradeOf = (s: { band: string; level_grade?: Partial<Record<Difficulty, string>> }, d: Difficulty) =>
  s.level_grade?.[d] ?? s.band;

export type Grade = { code: string; name: string; ord: number };
/** The school's grades in their order, and each one's name and place (goals/b0b-grades-from-the-table.yaml). */
export type Grades = { list: Grade[]; name: (code: string) => string; ord: (code: string) => number };

/** The school's grades, as the `grade` table holds them: read once a request, by every page that names or orders one.
 *  A grade's place is its row's order, never a number read from its code ("G10" is not Grade 1). */
export const grades = cache(async (): Promise<Grades> => {
  const list = await sql<Grade[]>`
    select g.code, g.name, g.ord from grade g join tenant t on t.id = g.tenant_id and t.slug = ${TENANT_SLUG} order by g.ord`;
  const by = new Map(list.map((g) => [g.code, g]));
  return { list, name: (code) => by.get(code)?.name ?? code, ord: (code) => by.get(code)?.ord ?? -1 };
});

/** Whether a class or child of `band` uses this level: its own grade's levels and those of the grades below
 *  (goals/f1e-the-grade-plan.yaml) — as the engine gives and refuses them (`shelf._levels`). */
export const usesLevel = (g: Grades, s: { band: string; level_grade?: Partial<Record<Difficulty, string>> }, d: Difficulty, band: string) =>
  g.ord(gradeOf(s, d)) <= g.ord(band);

export type SkillSet = {
  code: string;
  rung_code: string;
  name: string;
  /** The objectives its questions now count towards (live question links, ADR 0195), joined " · "; null before any. */
  objectives: string | null;
  learning_objective: string;
  philosophy: string[];
  misconception_codes: string[];
  difficulty: Record<Difficulty, Band>;
  levels: Difficulty[];
  status: "draft" | "ratified";
  ratified_by: string | null;
  /** Each level whose questions a person approved, with who and when (goals/f1d-questions-approved-per-level.yaml). */
  approved: Partial<Record<Difficulty, { by: string; at: string }>>;
  updated_at: string;
  band: string;
  /** The grade each level belongs to (`skill_level.grade`). */
  level_grade: Partial<Record<Difficulty, string>>;
  /** Who last moved a level to another grade, and when (goals/c1-whole-curriculum.yaml). */
  moved_by: string | null;
  moved_at: string | null;
  descriptor: string;
  skill_codes: string[];
  version: number;
  // Its place in the shared tree: grade (band) → subject → topic → skill → level (goals/t1-topics.yaml).
  topic_code: string | null;
  topic_name: string | null;
  topic_ord: number | null;
  /** The subject of its topic (skill → topic → subject). */
  subject_code: string | null;
  subject_name: string | null;
  /** Whether its topic is taught in the class asked about, or in any class of the scope (goals/f1f-taught-per-class.yaml). */
  taught: boolean;
};

/** A skill with what the bank holds for it: questions and ready-made worksheets (ADR 0026) per level. Only a page that shows
 *  those numbers asks for them (`countedSkillSets`); a list of skills alone never reads the question bank (CP-55). */
export type CountedSkillSet = SkillSet & {
  counts: Partial<Record<Difficulty, number>>;
  worksheets: Partial<Record<Difficulty, number>>;
};

/** The skills taught in a class (`section`), or in any class of the scope — a topic not taught there is not on the screen
 *  (goals/v1-only-what-is-taught.yaml, goals/f1f-taught-per-class.yaml) — or, with `untaught`, every skill: one is read
 *  and approved before its topic is taught, on its own page and the approval page (goals/ny1-needs-you.yaml). */
type SkillSetsAsked = { untaught?: boolean; scope?: Scope; section?: string; code?: string };

export async function skillSets({ untaught = false, scope = EVERY_CLASS, section, code }: SkillSetsAsked = {}): Promise<SkillSet[]> {
  const taught = section ? skillTaughtIn(sql`s.tenant_id`, sql`s.code`, section) : skillTaughtFor(scope, sql`s.tenant_id`, sql`s.code`);
  return sql<SkillSet[]>`
    select s.code, s.rung_code, s.name,
           (select string_agg(distinct o.title, ' · ' order by o.title) from question_objective q
            join learning_objective o on o.tenant_id = q.tenant_id and o.code = q.lo_code
            where q.tenant_id = s.tenant_id and q.skill_set_code = s.code and q.status = 'live') as objectives,
           s.learning_objective, s.philosophy,
           s.misconception_codes, public.skill_levels(s.tenant_id, s.code) as difficulty, ${levelsColumn()}, s.status, s.ratified_by,
           coalesce((select jsonb_object_agg(l.difficulty, jsonb_build_object('by', l.confirmed_by, 'at', l.confirmed_at))
                     from skill_level l where l.tenant_id = s.tenant_id and l.skill_code = s.code and l.confirmed_at is not null),
                    '{}'::jsonb) as approved,
           s.updated_at, s.version, s.grade as band,
           coalesce((select jsonb_object_agg(l.difficulty, l.grade) from skill_level l
                     where l.tenant_id = s.tenant_id and l.skill_code = s.code), '{}'::jsonb) as level_grade,
           s.level_band_by as moved_by, s.level_band_at as moved_at, s.descriptor, s.registry_codes as skill_codes, s.topic_code,
           t.name as topic_name, t.ord as topic_ord, su.code as subject_code, su.name as subject_name, ${taught} as taught
    from skill s
    left join topic t on t.tenant_id = s.tenant_id and t.code = s.topic_code
    left join subject su on su.tenant_id = t.tenant_id and su.code = t.subject_code
    where (${untaught} or ${taught}) ${code ? sql`and s.code = ${code}` : sql``}
    order by s.ladder_order nulls last, s.code`;
}

/** `skillSets`, each with its questions and worksheets per level, counted in one pass over each table for the skills asked
 *  (CP-55). Counted once per skill inside the skills' own query, the question bank (52,000 rows, 137 MB live) was read
 *  155 times for every list of skills — on pages that never showed a count — and the live database took 10 to 30 s. */
export async function countedSkillSets(asked: SkillSetsAsked = {}): Promise<CountedSkillSet[]> {
  const sets = await skillSets(asked);
  if (!sets.length) return [];
  const rows = await sql<{ code: string; difficulty: Difficulty; n: number; what: "counts" | "worksheets" }[]>`
    select skill_set_code as code, difficulty, count(*)::int as n, 'counts' as what from item
    where status = 'active' and source = 'generated' and skill_set_code = any(${sets.map((s) => s.code)})
    group by 1, 2
    union all
    select skill_set_code, difficulty, count(*)::int, 'worksheets' from sheet_template
    where source = 'library' and retired_at is null and skill_set_code = any(${sets.map((s) => s.code)})
    group by 1, 2`;
  const of = new Map(sets.map((s) => [s.code, { ...s, counts: {}, worksheets: {} } as CountedSkillSet]));
  for (const r of rows) {
    const s = of.get(r.code);
    if (s) s[r.what][r.difficulty] = r.n;
  }
  return [...of.values()];
}

/** One skill: its own row and its own counts, never the whole list read to find it. */
export async function skillSet(code: string, scope: Scope = EVERY_CLASS): Promise<CountedSkillSet | undefined> {
  const [s] = await countedSkillSets({ untaught: true, scope, code });
  return s;
}

export type Skill = { code: string; name: string; description: string; rungs: string[] };

/** The registry's skills a skill set practises — each reached through the skill set, the way to its topic and so to
 *  its subject — with the rungs (the skill sets' second codes) that carry it. */
export async function setSkills(): Promise<Skill[]> {
  return sql<Skill[]>`
    select k.code, k.name, k.description,
           coalesce(array_agg(r.rung_code order by r.ladder_order) filter (where r.rung_code is not null), '{}') as rungs
    from registry_skill k
    left join skill r on r.tenant_id = k.tenant_id and k.code = any(r.registry_codes)
    where exists (select 1 from skill ss where ss.tenant_id = k.tenant_id and k.code = any(ss.registry_codes))
    group by k.code, k.name, k.description
    order by k.code`;
}

/** The page of the skill set an assessment is on, or null: an old paper can carry the code of a skill set since retired, which has none. */
export async function assessmentSkillPage(set: string): Promise<string | null> {
  const href = assessmentSkillHref(set);
  if (!href) return null;
  const [there] = await sql`select 1 from skill where code = ${set} limit 1`;
  return there ? href : null;
}

// Every mistake's name for each operation, for each operation's skill, and for neither, by the database's one rule
// (`mistakeName` reads it). With `child`, only the mistakes that child's answers carry: a child's page names its own, and
// every mistake of the school named on each of its loads took most of that page's time (goals/res_results_by_topic.yaml).
//
// With `codes`, only those mistakes: a paper's page names the ones its answers carry and offers (every mistake of the school,
// named on each load, was ~0.4 s of the paper's page locally and several seconds on CI, 21 Dec 2026).
export async function misconceptionNames(child?: string, codes?: readonly string[]): Promise<Record<string, string>> {
  if (codes && !codes.length) return {};
  const theirs = codes
    ? sql`where code = any(${[...codes]}::text[])`
    : child
    ? sql`where code in (select unnest(misconception_codes) from evidence_event e where child_id = ${child}::uuid
                           and not exists (select 1 from answer_left_out x where x.item_result_id = e.item_result_id)
                         union
                         select unnest(r.misconception_codes) from item_result r join capture c on c.id = r.capture_id
                         join sheet_instance si on si.id = c.sheet_instance_id where si.child_id = ${child}::uuid
                         and not exists (select 1 from answer_left_out x where x.item_result_id = r.id))`
    : sql``;
  const rows = await sql<{ key: string; name: string }[]>`
    with codes as (select distinct code from misconception ${theirs}),
         ops as (select e.key as op, e.value as skill from config c, jsonb_each_text(c.value) e where c.key = 'skills.by_operation')
    select codes.code || '@' || ops.op as key, mistake_name(codes.code, null, ops.op) as name from codes, ops
    union all
    select codes.code || '|' || ops.skill, mistake_name(codes.code, ops.skill) from codes, ops
    union all
    select code, mistake_name(code, null) from codes`;
  return Object.fromEntries(rows.map((r) => [r.key, r.name]));
}

export const RULE_WORDS: Record<string, string> = {
  band_default: "Not enough of their own work yet, so this is the starting level for their grade.",
  from_state: "From what this child's last papers showed.",
  override: "An educator set this by hand.",
};

// `classes`: the classes a person teaches, as `engine staff add --class` puts them (ADR 0073, D1); the coordinator's are every class.
// `subjects`: the subject codes they teach (nav_teacher_scope_and_todo): none named is every subject.
// `password_set_at`: when that password was set, as the person themselves set it (goals/auth-email-password.yaml); a
// session cookie signed before it is no longer good. None means a password nobody has set since that rule (or none at all).
export type Staff = { id?: string; email: string; name: string; role: string; password?: string; password_set_at?: string; classes?: string[]; subjects?: string[] };

export async function staffList(): Promise<Staff[]> {
  // Anonymous on purpose: this is how we learn who is asking, so asking "who" through `sql` would wait on itself. The
  // list is `staff` + `pii.staff` (CP-27 group 4), read through the one function the website may call for it; `id` is
  // the member of staff's id, what every request then asks as. `password_set_at` as the ISO text the cookie check reads.
  const rows = await rawSql<(Omit<Staff, "password_set_at"> & { password_set_at: Date | null })[]>`
    select id, email, name, role, password, password_set_at, classes, subjects from public.staff_list(${TENANT_SLUG})`;
  return rows.map((r) => ({
    ...r,
    password: r.password ?? undefined,
    password_set_at: r.password_set_at ? r.password_set_at.toISOString() : undefined,
  }));
}

// ---- Child Growth: what confirmed evidence says about one child, and what still waits for a person.

export type ChildRow = {
  id: string;
  roll_no: string;
  section: string;
  band: string;
  first_name: string;
  last_name: string | null;
  class_id: string | null;
  n_events: number;
  n_pending: number;
  n_papers: number;
};

// Every name read goes through pii.read_child, which logs who asked (rule 6); so a name is read only for a child the page
// shows — the classes the person sees, or the one child it is about (goals/ux1-who-sees-what.yaml). The rows are chosen
// before any name is read: `where` names `c` alone, and is applied as `child` is scanned, ahead of the logged accessor.
async function childRows(actor: string, where: ReturnType<typeof inScope>): Promise<ChildRow[]> {
  return sql<ChildRow[]>`
    select c.id, c.roll_no, c.section, c.class_id, c.band, p.first_name, p.last_name,
           (select count(*)::int from answer_placed e
              left join item_result r on r.id = e.item_result_id left join capture k on k.id = r.capture_id
             where e.child_id = c.id and e.confirmed_by is not null and (k.id is null or k.superseded_by is null)) as n_events,
           (select count(*)::int from item_result r join capture k on k.id = r.capture_id
              join sheet_instance si on si.id = k.sheet_instance_id
             where si.child_id = c.id and r.state = 'candidate' and not exists (select 1 from answer_left_out x where x.item_result_id = r.id) and k.superseded_by is null) as n_pending,
           (select count(*)::int from capture k join sheet_instance si on si.id = k.sheet_instance_id
             where si.child_id = c.id and k.superseded_by is null) as n_papers
    from (select * from child_now c where c.active and ${where}) c, lateral pii.read_child(c.id, ${actor}) p
    order by c.section, roll_order(c.roll_no), c.roll_no`;
}

/** The children on the roll of the classes a person sees, each name read in their name. A daycare-only child (no grade,
 *  ADR 0159 item 7) is on no class's roll. */
export type RollChild = Pick<ChildRow, "id" | "roll_no" | "section" | "band" | "first_name">;

export async function childrenOnRoll(actor: string, scope: Scope): Promise<ChildRow[]> {
  return childRows(actor, sql`c.band is not null and ${inScope(scope, sql`c.section`)}`);
}

/** The same roll, names and places only, for a page that counts nothing (print a worksheet for children). */
export async function rollNames(actor: string, scope: Scope): Promise<RollChild[]> {
  // names and places only: the counts `childRows` adds cost seconds for a school's roll (worksheet page 8 s on live, 11 Dec 2026)
  return sql<RollChild[]>`
    select c.id, c.roll_no, c.section, c.band, p.first_name
    from (select * from child_now c where c.active and c.band is not null and ${inScope(scope, sql`c.section`)}) c, lateral pii.read_child(c.id, ${actor}) p
    order by c.section, roll_order(c.roll_no), c.roll_no`;
}

/** One child on the roll, the only name read. */
export async function childHeader(id: string, actor: string): Promise<ChildRow | undefined> {
  const [row] = await childRows(actor, sql`c.id = ${id}::uuid`);
  return row;
}

/** The family a child belongs to; null for a child whose family is not on record. */
export async function familyOfChild(id: string): Promise<string | null> {
  const [row] = await sql<{ family_id: string }[]>`select family_id from family_child where child_id = ${id}::uuid`;
  return row?.family_id ?? null;
}

export type PendingResult = {
  id: string;
  paper: string;
  date: string | null;
  item_key: string;
  /** The question's number on its page, as the paper prints it: never the bank's key. */
  slot: string;
  question: string;
  answer: string | null;
  read: string;
  attempted: boolean;
  working: string;
  status: string;
  misconception_codes: string[];
  // what a mistake on it is named for: its operation, else the skill each mistake was charged to, else its own skill
  op: string | null;
  mistake_skills: Record<string, string> | null;
  skill_code: string;
  capture_id: string;
  paper_id: string;
  page: number;
  file_page: number;
  box: number[] | null;
};

/** The child's answers still waiting, of the papers this person sees (`staff_sees`, goals/own_who_sees_answers.yaml). */
export async function pendingResults(id: string, me: Who): Promise<PendingResult[]> {
  return sql<PendingResult[]>`
    select r.id, ${paperName("t")} as paper, coalesce(t.key ->> 'date', c.created_at::date::text) as date,
           i.item_key, result_slot(i.item_key, r.raw_read::jsonb) as slot, coalesce(i.spec ->> 'question', i.stem) as question, result_response(i.responses, r.rid) ->> 'answer' as answer,
           r.capture_id, si.id as paper_id,
           coalesce((r.raw_read::jsonb ->> 'page')::int, (i.spec ->> 'page')::int, 1) as page,
           coalesce((r.raw_read::jsonb ->> 'file_page')::int, (r.raw_read::jsonb ->> 'page')::int, (i.spec ->> 'page')::int, 1) as file_page,
           ${ownBox()} as box,
           coalesce(r.raw_read::jsonb ->> 'child_answer', '') as read,
           coalesce((r.raw_read::jsonb ->> 'attempted')::boolean, false) as attempted,
           coalesce(r.raw_read::jsonb ->> 'working_summary', '') as working,
           r.status, r.misconception_codes, i.skill_codes[1] as skill_code,
           operation_sign(i.spec ->> 'op') as op, i.mistake_skills
    from item_result r
    join item i on i.id = r.item_id
    join capture c on c.id = r.capture_id
    join sheet_instance si on si.id = c.sheet_instance_id
    join sheet_template t on t.id = si.sheet_template_id
    where si.child_id = ${id}::uuid and r.state = 'candidate' and not exists (select 1 from answer_left_out x where x.item_result_id = r.id) and c.superseded_by is null and ${seesSheet(me, sql`si.id`)}
    order by t.key ->> 'date', si.id, page, i.item_key`;
}

export type Evidence = {
  rung_code: string;
  skill_code: string;
  date: string | null;
  paper: string;
  item_key: string;
  /** The question's number on its page, as the paper prints it: never the bank's key. */
  slot: string;
  question: string;
  answer: string | null;
  read: string;
  working: string;
  status: string;
  misconception_codes: string[];
  // the question's operation, as `operation_sign` folds it: what its mistakes are named for, before `skill_code`
  op: string | null;
  /** The answer's own id: one answer is a row for each skill its question tests, and this is what makes it one. */
  id: string;
  /** What a person typed as the child's answer when they checked it (read_correction); '' is "nothing"; null, nobody typed. */
  typed: string | null;
  /** Right, wrong or blank, when a person judged the answer without typing one. */
  judged: string | null;
};

// Every confirmed answer, with the question and what the child wrote, so a rung's state can be
// opened up to the work it rests on.
export async function childEvidence(id: string): Promise<Evidence[]> {
  return sql<Evidence[]>`
    select r.id, coalesce(i.rung_code, e.rung_code) as rung_code, e.skill_code, t.key ->> 'date' as date, ${paperName("t")} as paper, i.item_key,
           result_slot(i.item_key, r.raw_read::jsonb) as slot,
           coalesce(i.spec ->> 'question', i.stem) as question,
           coalesce(i.spec ->> 'answer', result_response(i.responses, r.rid) ->> 'answer') as answer,
           coalesce(r.raw_read::jsonb ->> 'child_answer', '') as read,
           coalesce(r.raw_read::jsonb ->> 'working_summary', '') as working,
           r.status, e.misconception_codes, operation_sign(i.spec ->> 'op') as op,
           case when k.judged is null then k.human_read end as typed, k.judged
    from evidence_placed e
    join item_result r on r.id = e.item_result_id
    join item i on i.id = r.item_id
    -- the person's latest word on this answer: what they typed the child wrote, or the mark they gave it
    left join lateral (
      select rc.human_read, rc.judged from read_correction rc where rc.item_result_id = r.id order by rc.created_at desc limit 1
    ) k on true
    join capture c on c.id = r.capture_id
    join sheet_instance si on si.id = c.sheet_instance_id
    join sheet_template t on t.id = si.sheet_template_id
    where e.child_id = ${id}::uuid and e.confirmed_by is not null and c.superseded_by is null
    order by t.key ->> 'date', i.item_key`;
}

export type Paper = { id: string; sheet: string; title: string; date: string | null; pages: number; status: string; n_results: number; n_confirmed: number };

export async function childPapers(id: string, me: Who): Promise<Paper[]> {
  return sql<Paper[]>`
    select c.id, si.id as sheet, coalesce(t.key ->> 'title', t.code) as title, t.key ->> 'date' as date, c.pages, c.status,
           (select count(*)::int from item_result r where r.capture_id = c.id) as n_results,
           (select count(*)::int from item_result r where r.capture_id = c.id and r.state = 'confirmed') as n_confirmed
    from capture c
    join sheet_instance si on si.id = c.sheet_instance_id
    join sheet_template t on t.id = si.sheet_template_id
    where si.child_id = ${id}::uuid and c.superseded_by is null and ${seesSheet(me, sql`si.id`)}
    order by t.key ->> 'date', c.created_at`;
}
