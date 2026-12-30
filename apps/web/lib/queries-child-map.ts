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

/** The name the school calls the map's subject (subject.label of config `curriculum.scope`.subject), for the page's title. */
export async function mapSubjectLabel(): Promise<string> {
  const [r] = await sql<{ label: string | null }[]>`
    select s.label from config c join subject s on s.tenant_id = c.tenant_id and s.code = c.value ->> 'subject'
    where c.key = 'curriculum.scope' limit 1`;
  return r?.label ?? "";
}

/** The subject the map draws is the curriculum's own (config `curriculum.scope`.subject, ADR 0197: maths first), never a code written here. */
/** The rows of `graph_objective_states`, with the child's answers read before they are joined: inside the function the join is
 *  planned over every child's answers, and on live one child took 9 s, past the 7 s limit (29 Dec 2026). */
export async function childMap(child: string, band: string): Promise<MapObjective[]> {
  return sql<MapObjective[]>`
    with o as materialized (
      select evidence_id, lo_code from evidence_objective where child_id = ${child}::uuid and lo_code is not null
    ), g as materialized (
      select id, answer, difficulty from graph_answer where child_id = ${child}::uuid
    ), seen as (
      select o.lo_code, g.difficulty, count(distinct g.answer)::int as n_answers from g join o on o.evidence_id = g.id group by 1, 2
    ), s as (
      select w.unit as lo_code, w.difficulty, w.level_ord, seen.n_answers, w.latest_at as last_seen, w.repeating as repeating_misconception,
             graph_state_of(w.tenant_id, w.n_events, w.share, w.days, w.adults, w.min_adults, w.repeating, w.latest_share,
                            w.rechecked, w.harder) as state
      from graph_level_window(${child}::uuid, true) w
      join seen on seen.lo_code = w.unit and seen.difficulty is not distinct from w.difficulty
      where w.scope = 'objective'
    ),
    lo as (
      select o.code, o.title, ${taughtAs("o")} as taught_as, coalesce(u.title, o.unit) as unit, u.ord as cu_ord,
             coalesce(o.unit_ord, o.ord) as own_ord
      from learning_objective o
      left join curriculum_unit u on u.tenant_id = o.tenant_id and u.code = o.unit_code and u.status <> 'retired'
      where o.band = ${band} and not o.retired
        and o.subject_code = (select c.value ->> 'subject' from config c where c.tenant_id = o.tenant_id and c.key = 'curriculum.scope')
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

/** One objective over time: each paper's answers on it, by level, oldest first. The child's own answers on the objective are
 *  read first, then their graph rows by the child: joined in one go, both views planned over every child's answers and ran
 *  past the database's 7 s limit on CI (21 Dec 2026, a click on an objective that never opened its dialog). */
export async function objectiveOverTime(child: string, lo: string): Promise<ObjectiveDay[]> {
  return sql<ObjectiveDay[]>`
    with o as materialized (
      select evidence_id from evidence_objective where child_id = ${child}::uuid and lo_code = ${lo}
    ), g as materialized (
      select * from graph_answer where child_id = ${child}::uuid and id in (select evidence_id from o)
    )
    select to_char(min(g.day), 'FMDD-Mon') as day, ${paperName("t", "si")} as paper, g.difficulty, count(distinct g.answer)::int as n,
           count(distinct g.answer) filter (where g.correct)::int as right,
           coalesce(array_agg(distinct m) filter (where m is not null), '{}') as mistakes
    from g
    join item_result r on r.id = g.answer
    join capture c on c.id = r.capture_id
    join sheet_instance si on si.id = c.sheet_instance_id
    join sheet_template t on t.id = si.sheet_template_id
    left join lateral unnest(g.misconception_codes) m on true
    group by si.id, t.id, g.difficulty, g.level_ord
    order by min(g.day), g.level_ord`;
}
