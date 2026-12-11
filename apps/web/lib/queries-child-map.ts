import { sql } from "./db";
import { taughtAs } from "./taught-as";
import { paperName } from "./queries-papers";

// A child's map (ADR 0197 item 4, drawing SO-child-map): every objective of the child's grade in one subject, in teaching order,
// with what the child's answers say on each. The states are `graph_objective_states` (Ring B, read on demand): an objective is
// only coloured by answers that reach it through a live question link (`evidence_objective`), never guessed.

export type MapLevel = {
  difficulty: string | null;
  level_ord: number;
  state: string;
  n_answers: number;
  repeating: string | null;
  last_seen: string;
};

export type MapObjective = {
  code: string;
  title: string;
  /** The topic names educators taught it under (the skill map's), when they differ from the title: "Taught as". */
  taught_as: string | null;
  unit: string;
  /** Teaching order: the unit's place, then the objective's in it (the curriculum's when it has one, else the code). */
  unit_ord: number;
  levels: MapLevel[];
};

/** The subject a grade's map shows, and its name: the one most of the grade's live question links reach, else the subject
 *  whose answers are marked by lookup (ADR 0197: maths first, because that is where answers are marked and linked). Rows
 *  decide, so no code names a subject. Null when neither exists. */
export async function mapSubject(band: string): Promise<{ code: string; name: string } | null> {
  const [row] = await sql<{ code: string; name: string }[]>`
    with pick as (
      select coalesce(
        (select lo.subject_code
         from question_objective qo
         join learning_objective lo on lo.tenant_id = qo.tenant_id and lo.code = qo.lo_code
         where qo.status = 'live' and lo.band = ${band} and not lo.retired
         group by lo.subject_code order by count(*) desc, lo.subject_code limit 1),
        (select code from subject where mark_mode = 'lookup' order by code limit 1)) as code
    )
    select s.code, coalesce(s.label, s.name) as name from pick join subject s on s.code = pick.code limit 1`;
  return row ?? null;
}

/** The objectives of the child's grade in `subject`, each with its levels' states (none: not seen yet). */
export async function childMap(child: string, band: string, subject: string): Promise<MapObjective[]> {
  return sql<MapObjective[]>`
    with s as (select * from graph_objective_states(${child}::uuid)),
    lo as (
      select o.code, o.title, ${taughtAs("o")} as taught_as, coalesce(u.title, o.unit) as unit, u.ord as cu_ord,
             coalesce(o.unit_ord, o.ord) as own_ord
      from learning_objective o
      left join curriculum_unit u on u.tenant_id = o.tenant_id and u.code = o.unit_code and u.status <> 'retired'
      where o.band = ${band} and o.subject_code = ${subject} and not o.retired
    ), units as (  -- a unit's place: the curriculum's, else where its first objective falls
      select unit, coalesce(min(cu_ord), 1000 + dense_rank() over (order by min(code))) as unit_ord from lo group by unit
    )
    select lo.code, lo.title, lo.taught_as, lo.unit, units.unit_ord,
           coalesce((
             select jsonb_agg(jsonb_build_object('difficulty', s.difficulty, 'level_ord', s.level_ord, 'state', s.state,
                                                 'n_answers', s.n_answers, 'repeating', s.repeating_misconception,
                                                 'last_seen', s.last_seen) order by s.level_ord)
             from s where s.lo_code = lo.code), '[]'::jsonb) as levels
    from lo join units using (unit)
    order by units.unit_ord, lo.own_ord nulls last, lo.code`;
}

/** The child's answers that reach no objective yet: their question's kind has no live link. Counted nowhere on the map. */
export async function unlinkedAnswers(child: string): Promise<{ n: number; papers: number }> {
  const [row] = await sql<{ n: number; papers: number }[]>`
    select count(distinct o.item_result_id)::int as n, count(distinct g.paper)::int as papers
    from evidence_objective o join graph_answer g on g.id = o.evidence_id
    where o.child_id = ${child}::uuid and o.lo_code is null`;
  return row ?? { n: 0, papers: 0 };
}

export type ObjectiveDay = { day: string; paper: string; difficulty: string | null; n: number; right: number; mistakes: string[] };

/** One objective over time: each paper's answers on it, by level, oldest first. */
export async function objectiveOverTime(child: string, lo: string): Promise<ObjectiveDay[]> {
  return sql<ObjectiveDay[]>`
    select to_char(min(g.day), 'DD Mon') as day, ${paperName("t")} as paper, g.difficulty, count(distinct g.answer)::int as n,
           count(distinct g.answer) filter (where g.correct)::int as right,
           coalesce(array_agg(distinct m) filter (where m is not null), '{}') as mistakes
    from evidence_objective o
    join graph_answer g on g.id = o.evidence_id
    join item_result r on r.id = g.answer
    join capture c on c.id = r.capture_id
    join sheet_instance si on si.id = c.sheet_instance_id
    join sheet_template t on t.id = si.sheet_template_id
    left join lateral unnest(g.misconception_codes) m on true
    where o.child_id = ${child}::uuid and o.lo_code = ${lo}
    group by si.id, t.id, g.difficulty, g.level_ord
    order by min(g.day), g.level_ord`;
}
