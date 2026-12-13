import { unstable_cache } from "next/cache";
import { CURRICULUM_TAG, CURRICULUM_SECONDS } from "./curriculum-cache";
import { sql } from "./db";

// The curriculum map (Nimish, 12-13 Dec 2026: "the curriculum map page doesn't show the whole map: grade to subject to topic to learning
// objective to lessons to questions"). For a subject whose chain is built (it has units, ADR 0195), every step of the chain counted per
// objective: linked to Cambridge, has a live lesson, has active questions (through a live link of their kind), assessed (a child's answer reached it), and whether the unit is
// signed. Only objectives placed in a unit count: the ones in no unit are school events and projects, placed nowhere by design.
// Reads are kept like the tree's (CURRICULUM_SECONDS, cleared by any edit the website makes); the engine's writes show within a minute.

const kept = { revalidate: CURRICULUM_SECONDS, tags: [CURRICULUM_TAG] };

/** A step of the chain counted for a set of objectives. */
export type Chain = { objectives: number; cambridge: number; lesson: number; questions: number; assessed: number; whole: number };
export type GradeLine = Chain & { grade: string; units: number; signed: number };
export type UnitLine = Chain & { code: string; ord: number; title: string; signed: boolean };
export type ObjectiveLine = { code: string; ord: number; title: string; heading: string; cambridge: boolean; lesson: boolean; questions: boolean; assessed: boolean };
export type CamLine = { code: string; relation: string; text: string };
export type LessonLine = { code: string; title: string; minutes: number; kind: string; status: string; misconception: string; signedAt: string | null; taught: boolean };
export type KindLine = { skill: string; skillName: string; template: string; sample: string; easy: number; medium: number; hard: number; advance: number };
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
};

// A Cambridge line: the school's link to a statement of a Cambridge framework that says how far the objective covers it.
const LINKED = ["meets", "partly_meets", "extends"];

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

/** Every objective of a subject that sits in a unit, with each step of its chain as true or false: the one read the grade and unit counts come from. */
const objectivesOf = unstable_cache(
  async (subject: string) =>
    sql<(ObjectiveLine & { grade: string; unit: string })[]>`
      select lo.code, lo.band as grade, lo.unit_code as unit, coalesce(lo.unit_ord, 0)::int as ord, lo.title, coalesce(lo.unit, '') as heading,
        exists (select 1 from objective_statement os where os.tenant_id = lo.tenant_id and os.lo_code = lo.code
                and os.framework_code like 'CAM-%' and os.relation = any(${LINKED})) as cambridge,
        exists (select 1 from lesson l where l.tenant_id = lo.tenant_id and l.lo_code = lo.code and l.status = 'live') as lesson,
        exists (select 1 from item_objective io where io.tenant_id = lo.tenant_id and io.lo_code = lo.code) as questions,
        exists (select 1 from evidence_objective e where e.tenant_id = lo.tenant_id and e.lo_code = lo.code) as assessed
      from learning_objective lo
      join curriculum_unit u on u.tenant_id = lo.tenant_id and u.code = lo.unit_code and u.status <> 'retired'
      where not lo.retired and lo.subject_code = ${subject}
      order by lo.band, u.ord, lo.unit_ord`,
  ["curriculum-map-objectives"],
  kept,
);

const unitsOf = unstable_cache(
  async (subject: string) =>
    sql<{ code: string; grade: string; ord: number; title: string; signed: boolean }[]>`
      select code, grade, ord, title, status in ('signed', 'live') as signed from curriculum_unit
      where subject_code = ${subject} and status <> 'retired' order by grade, ord`,
  ["curriculum-map-units"],
  kept,
);

const count = (rows: readonly ObjectiveLine[]): Chain => ({
  objectives: rows.length,
  cambridge: rows.filter((r) => r.cambridge).length,
  lesson: rows.filter((r) => r.lesson).length,
  questions: rows.filter((r) => r.questions).length,
  assessed: rows.filter((r) => r.assessed).length,
  whole: rows.filter((r) => r.cambridge && r.lesson && r.questions).length,
});

/** The whole map of a subject: a line per grade, a line per unit, a line per objective; all from two reads. */
export async function subjectMap(subject: string) {
  const [objs, units] = await Promise.all([objectivesOf(subject), unitsOf(subject)]);
  const grades = [...new Set(units.map((u) => u.grade))];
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
    const [cam, lessons, seen, kinds] = await Promise.all([
      sql<CamLine[]>`
        select coalesce(fs.printed_code, os.statement_code) as code, os.relation, coalesce(fs.text, '') as text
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
      sql<KindLine[]>`
        select coalesce(io.skill_set_code, '') as skill,
          coalesce((select s.name from skill s where s.tenant_id = io.tenant_id and s.code = io.skill_set_code limit 1), 'Old scanned papers') as "skillName",
          io.template, coalesce((array_agg(nullif(btrim(i.stem), '') order by i.times_used desc nulls last) filter (where nullif(btrim(i.stem), '') is not null))[1], '') as sample,
          count(*) filter (where io.difficulty = 'Easy')::int as easy, count(*) filter (where io.difficulty = 'Medium')::int as medium,
          count(*) filter (where io.difficulty = 'Hard')::int as hard, count(*) filter (where io.difficulty = 'Advance')::int as advance
        from item_objective io join item i on i.id = io.item_id
        where io.lo_code = ${code}
        group by io.tenant_id, io.skill_set_code, io.template
        order by io.skill_set_code nulls last, io.template`,
    ]);
    const s = seen[0] ?? { answers: 0, children: 0, old: 0, last: null };
    return { ...lo, cam, lessons, answers: s.answers, children: s.children, oldPapers: s.old, last: s.last, kinds };
  },
  ["curriculum-map-objective"],
  kept,
);
