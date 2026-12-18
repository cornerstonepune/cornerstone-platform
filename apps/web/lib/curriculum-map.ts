import { unstable_cache } from "next/cache";
import { CURRICULUM_TAG, CURRICULUM_SECONDS } from "./curriculum-cache";
import { sql } from "./db";

// The curriculum map (Nimish, 12-13 Dec 2026: "the curriculum map page doesn't show the whole map: grade to subject to topic to learning
// objective to lessons to questions"). For a subject whose chain is built (it has units, ADR 0195), every step of the chain counted per
// objective: linked to Cambridge, has a live lesson, has active questions (through a live link of their kind), assessed (a child's answer reached it), and whether the unit is
// signed. Only objectives placed in a unit count: the ones in no unit are school events and projects, placed nowhere by design.
// Reads are kept like the tree's (CURRICULUM_SECONDS, cleared by any edit the website makes); the engine's writes show within 15 minutes.

const kept = { revalidate: CURRICULUM_SECONDS, tags: [CURRICULUM_TAG] };

/** A step of the chain counted for a set of objectives. */
export type Chain = { objectives: number; inUnit: number; cambridge: number; lesson: number; questions: number; assessed: number; whole: number };
export type GradeLine = Chain & { grade: string; units: number; signed: number };
export type UnitLine = Chain & { code: string; ord: number; title: string; signed: boolean };
export type ObjectiveLine = { code: string; ord: number; title: string; heading: string; cambridge: boolean; lesson: boolean; questions: boolean; anyQuestions: boolean; assessed: boolean };
export type CamLine = { code: string; relation: string; text: string; items: string[] };
export type LessonLine = { code: string; title: string; minutes: number; kind: string; status: string; misconception: string; signedAt: string | null; taught: boolean };
/** A kind of question that tests the objective, with how many of its questions sit at each level (keyed by the level's code). */
export type KindLine = { skill: string; skillName: string; template: string; sample: string; at: Record<string, number> };
export type ObjectiveDetail = {
  code: string;
  title: string;
  heading: string;
  cam: CamLine[];
  lessons: LessonLine[];
  answers: number;
  children: number;
  oldPapers: number;
  last: string | null;
  kinds: KindLine[];
  /** the school's levels in order, from the `difficulty` table */
  levels: string[];
  /** fewest questions a level needs before the objective's questions are full (config `curriculum.questions_per_level`) */
  perLevel: number;
};

// A Cambridge line: the school's link to a statement of a Cambridge framework that says how far the objective covers it.
// "Goes beyond" (extends) is shown on the objective but does not count as linked: the finish line (bin/prod-bar-curriculum.sql) and
// this page use the same words, so the page and the nightly check never disagree. An objective with a written reason
// (config `curriculum.no_statement.<code>`) counts as linked.
const LINKED = ["meets", "partly_meets", "extends"];
const COUNTS = ["meets", "partly_meets"];

/** The subjects whose chain is built (they have units), in the school's subject order. */
export const mapSubjects = unstable_cache(
  async (): Promise<{ code: string; name: string }[]> =>
    sql<{ code: string; name: string }[]>`
      select su.code, coalesce(su.label, su.name) as name from subject su
      where exists (select 1 from curriculum_unit u where u.tenant_id = su.tenant_id and u.subject_code = su.code and u.status <> 'retired')
      order by coalesce(su.label, su.name)`,
  ["curriculum-map-subjects"],
  kept,
);

/** The grades that have an objective, any subject: the tree's grades, for the links to it. */
export const gradesWithObjectives = unstable_cache(
  async (): Promise<string[]> => (await sql<{ band: string }[]>`select distinct band from learning_objective where not retired`).map((r) => r.band),
  ["curriculum-map-grades"],
  kept,
);

/** Every taught objective of a subject (academic, not retired, not a school event: config `curriculum.units` not_units), placed in
 * a unit or not, with each step of its chain as true or false: the one read the grade and unit counts come from. "Questions" means
 * full: at least `curriculum.questions_per_level` active questions at every level; `anyQuestions` is one or more. */
const objectivesOf = unstable_cache(
  async (subject: string) =>
    sql<(ObjectiveLine & { grade: string; unit: string | null })[]>`
      with per_level as (select tenant_id, (value #>> '{}')::int as n from config where key = 'curriculum.questions_per_level'),
      not_units as (select tenant_id, jsonb_array_elements_text(value -> 'not_units') as u from config where key = 'curriculum.units'),
      at_level as (
        select io.lo_code, io.difficulty, count(*)::int as n from item_objective io
        join learning_objective o on o.tenant_id = io.tenant_id and o.code = io.lo_code
        where o.subject_code = ${subject} group by io.lo_code, io.difficulty)
      select lo.code, lo.band as grade, u.code as unit, coalesce(lo.unit_ord, 0)::int as ord, lo.title, coalesce(lo.unit, '') as heading,
        (exists (select 1 from objective_statement os where os.tenant_id = lo.tenant_id and os.lo_code = lo.code
                and os.framework_code like 'CAM-%' and os.relation = any(${COUNTS}))
         or exists (select 1 from config c where c.tenant_id = lo.tenant_id and c.key = 'curriculum.no_statement.' || lo.code and btrim(c.value #>> '{}') <> '')) as cambridge,
        exists (select 1 from lesson l where l.tenant_id = lo.tenant_id and l.lo_code = lo.code and l.status = 'live') as lesson,
        exists (select 1 from difficulty d where d.tenant_id = lo.tenant_id)
          and not exists (select 1 from difficulty d where d.tenant_id = lo.tenant_id
            and coalesce((select a.n from at_level a where a.lo_code = lo.code and a.difficulty = d.code), 0)
                < coalesce((select p.n from per_level p where p.tenant_id = lo.tenant_id), 1)) as questions,
        exists (select 1 from at_level a where a.lo_code = lo.code) as "anyQuestions",
        exists (select 1 from evidence_objective e where e.tenant_id = lo.tenant_id and e.lo_code = lo.code) as assessed
      from learning_objective lo
      left join curriculum_unit u on u.tenant_id = lo.tenant_id and u.code = lo.unit_code and u.status <> 'retired'
      left join grade g on g.tenant_id = lo.tenant_id and g.code = lo.band
      where not lo.retired and lo.subject_code = ${subject} and lo.kind = 'academic'
        and not exists (select 1 from not_units n where n.tenant_id = lo.tenant_id and n.u = lo.unit)
      order by g.ord nulls last, u.ord nulls last, lo.unit_ord`,
  ["curriculum-map-objectives-v2"],
  kept,
);

const unitsOf = unstable_cache(
  async (subject: string) =>
    sql<{ code: string; grade: string; ord: number; title: string; signed: boolean }[]>`
      select u.code, u.grade, u.ord, u.title, u.status in ('signed', 'live') as signed from curriculum_unit u
      left join grade g on g.tenant_id = u.tenant_id and g.code = u.grade
      where u.subject_code = ${subject} and u.status <> 'retired' order by g.ord nulls last, u.ord`,
  ["curriculum-map-units"],
  kept,
);

const count = (rows: readonly (ObjectiveLine & { unit: string | null })[]): Chain => ({
  objectives: rows.length,
  inUnit: rows.filter((r) => r.unit).length,
  cambridge: rows.filter((r) => r.cambridge).length,
  lesson: rows.filter((r) => r.lesson).length,
  questions: rows.filter((r) => r.questions).length,
  assessed: rows.filter((r) => r.assessed).length,
  whole: rows.filter((r) => r.unit && r.cambridge && r.lesson && r.questions).length,
});

/** The whole map of a subject: a line per grade, a line per unit, a line per objective; all from two reads. */
export async function subjectMap(subject: string) {
  const [objs, units] = await Promise.all([objectivesOf(subject), unitsOf(subject)]);
  const grades = [...new Set([...units.map((u) => u.grade), ...objs.map((o) => o.grade)])];
  const gradeLines: GradeLine[] = grades.map((g) => {
    const us = units.filter((u) => u.grade === g);
    return { grade: g, units: us.length, signed: us.filter((u) => u.signed).length, ...count(objs.filter((o) => o.grade === g)) };
  });
  const unitLines = (grade: string): UnitLine[] =>
    units.filter((u) => u.grade === grade).map((u) => ({ code: u.code, ord: u.ord, title: u.title, signed: u.signed, ...count(objs.filter((o) => o.unit === u.code)) }));
  const objectiveLines = (unit: string): ObjectiveLine[] => objs.filter((o) => o.unit === unit);
  return { grades: gradeLines, unitLines, objectiveLines, total: { units: units.length, signed: units.filter((u) => u.signed).length, ...count(objs) } };
}

/** One objective end to end: its Cambridge lines, its lessons, the answers that reached it and its questions, kind by kind and level by level. */
export const objectiveDetail = unstable_cache(
  async (code: string): Promise<ObjectiveDetail | null> => {
    const [lo] = await sql<{ code: string; title: string; heading: string }[]>`
      select code, title, coalesce(unit, '') as heading from learning_objective where code = ${code} and not retired limit 1`;
    if (!lo) return null;
    const [cam, lessons, seen, kinds, levels, per] = await Promise.all([
      sql<CamLine[]>`
        select coalesce(fs.printed_code, os.statement_code) as code, os.relation, coalesce(fs.text, '') as text,
          coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(fs.items, '[]'::jsonb)) x), '{}') as items
        from objective_statement os
        left join framework_statement fs on fs.tenant_id = os.tenant_id and fs.framework_code = os.framework_code and fs.code = os.statement_code
        where os.lo_code = ${code} and os.framework_code like 'CAM-%' and os.relation = any(${LINKED})
        order by case os.relation when 'meets' then 0 when 'partly_meets' then 1 else 2 end, os.statement_code`,
      sql<LessonLine[]>`
        select code, title, minutes, engage_kind as kind, status, misconception, to_char(signed_at, 'YYYY-MM-DD') as "signedAt", coalesce(taught, false) as taught
        from lesson where lo_code = ${code} and status not in ('retired', 'sent_back') order by ord`,
      sql<{ answers: number; children: number; old: number; last: string | null }[]>`
        select count(*)::int as answers, count(distinct child_id)::int as children, count(*) filter (where template = 'legacy')::int as old,
          to_char(max(observed_at), 'YYYY-MM-DD') as last
        from evidence_objective where lo_code = ${code}`,
      sql<(Omit<KindLine, "at"> & { at: Record<string, number> | null })[]>`
        with k as (
          select io.tenant_id, coalesce(io.skill_set_code, '') as skill, io.skill_set_code, io.template, io.difficulty, count(*)::int as n,
            (array_agg(nullif(btrim(i.stem), '') order by i.times_used desc nulls last) filter (where nullif(btrim(i.stem), '') is not null))[1] as sample
          from item_objective io join item i on i.id = io.item_id
          where io.lo_code = ${code}
          group by io.tenant_id, io.skill_set_code, io.template, io.difficulty
        )
        select k.skill, coalesce((select s.name from skill s where s.tenant_id = k.tenant_id and s.code = k.skill_set_code limit 1), 'Old scanned papers') as "skillName",
          k.template, coalesce(max(k.sample), '') as sample, jsonb_object_agg(coalesce(k.difficulty, ''), k.n) as at
        from k
        group by k.tenant_id, k.skill, k.skill_set_code, k.template
        order by k.skill_set_code nulls last, k.template`,
      sql<{ code: string }[]>`select code from difficulty where tenant_id = (select tenant_id from learning_objective where code = ${code} limit 1) order by ord`,
      sql<{ n: number }[]>`select (value #>> '{}')::int as n from config where key = 'curriculum.questions_per_level'
        and tenant_id = (select tenant_id from learning_objective where code = ${code} limit 1)`,
    ]);
    const s = seen[0] ?? { answers: 0, children: 0, old: 0, last: null };
    return { ...lo, cam, lessons, answers: s.answers, children: s.children, oldPapers: s.old, last: s.last, kinds: kinds.map((k) => ({ ...k, at: k.at ?? {} })), levels: levels.map((l) => l.code), perLevel: per[0]?.n ?? 1 };
  },
  ["curriculum-map-objective-v2"],
  kept,
);
