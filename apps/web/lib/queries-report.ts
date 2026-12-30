import { sql } from "./db";
import { skillTaughtIn } from "./taught";

// A child's report card (goals/u6-report-card.yaml): their skill map and the facts it rests on. Every number here is
// read from signed-off answers on readings nobody has superseded; nothing is estimated.

export type MapNode = {
  code: string;
  name: string;
  objective: string;
  rung_code: string;
  band: string;
  /** Its grade's place and name (`grade`): the map's columns run in this order, never in the codes' as text. */
  grade_ord: number;
  grade_name: string;
  ladder_order: number | null;
  lane: string;
  lane_name: string;
  state: string | null;
  right: number;
  wrong: number;
  wrong_working: number;
  blank: number;
};

/** The skill sets taught in the child's class (goals/f1f-taught-per-class.yaml), of the child's grade and the grades
 *  either side, and any other a signed-off answer of theirs landed on — each with the graph's state (the weakest of its
 *  skills, as the class card places a child) and the child's answers on it in the three signals: right, wrong (with or
 *  without working), blank. A skill set's lane is the registry skill it practises; its place in the lane is the school's
 *  ladder. */
export async function skillMap(id: string): Promise<MapNode[]> {
  return sql<MapNode[]>`
    with me as (select band from child_now where id = ${id}::uuid),
    st as (
      -- where the child stands on each skill, as every page counts it (ADR 0330)
      select w.rung_code, w.state from child_set_state w where w.child_id = ${id}::uuid),
    -- each signed-off answer once (answer_placed), not once per skill its question tests
    sig as (
      select a.placed_rung as rung_code,
             count(*) filter (where a.correct)::int as right,
             count(*) filter (where a.correct = false and coalesce(ir.working_shown, 'none') = 'none')::int as wrong,
             count(*) filter (where a.correct = false and coalesce(ir.working_shown, 'none') <> 'none')::int as wrong_working,
             count(*) filter (where a.correct is null)::int as blank
      from answer_placed a
      left join item_result ir on ir.id = a.item_result_id
      left join capture c on c.id = ir.capture_id
      where a.child_id = ${id}::uuid and a.confirmed_by is not null and (c.id is null or c.superseded_by is null)
      group by a.placed_rung)
    select ss.code, ss.name, coalesce(ss.learning_objective, '') as objective, ss.rung_code,
           ss.grade as band, g.ord as grade_ord, g.name as grade_name, ss.ladder_order, ss.registry_codes[1] as lane,
           coalesce(k.name, ss.registry_codes[1]) as lane_name,
           st.state, coalesce(sig.right, 0) as right, coalesce(sig.wrong, 0) as wrong,
           coalesce(sig.wrong_working, 0) as wrong_working, coalesce(sig.blank, 0) as blank
    from skill ss
    join topic t on t.tenant_id = ss.tenant_id and t.code = ss.topic_code
      and ${skillTaughtIn(sql`ss.tenant_id`, sql`ss.code`, sql`(select section from child_now where id = ${id}::uuid)`)}
    join grade g on g.tenant_id = ss.tenant_id and g.code = ss.grade
    left join st on st.rung_code = ss.rung_code
    left join sig on sig.rung_code = ss.rung_code
    left join lateral (select name from registry_skill where code = ss.registry_codes[1] limit 1) k on true
    where ss.status is distinct from 'retired'
      and (abs(g.ord - grade_ord(ss.tenant_id, (select band from me))) <= 1
           or st.rung_code is not null or sig.rung_code is not null)
    order by ss.registry_codes[1], g.ord, ss.ladder_order nulls last, ss.code`;
}

export type Coverage = {
  papers: number;
  answers: number;
  signed: number;
  first: string | null;
  last: string | null;
  /** every signed-off answer in the three signals: the `signed` on papers and `in_class`, those given with no paper */
  right: number;
  wrong: number;
  wrong_working: number;
  blank: number;
  in_class: number;
};

/** What the card rests on: the child's papers read and not superseded, their answers, how many a person signed off, how those went,
 *  and the dates of the signed-off answers. A question left out of its assessment's marks is no answer here (ADR 0168). The one home of
 *  a card's count of answers (ADR 0330): the map's own counts leave out a skill the class has not been taught. */
export async function coverage(id: string): Promise<Coverage> {
  const [c] = await sql<Coverage[]>`
    with read as (
      select count(distinct c.id)::int as papers, count(ir.id)::int as answers,
             count(ir.id) filter (where ir.state = 'confirmed')::int as signed
      from capture c
      join sheet_instance si on si.id = c.sheet_instance_id
      join item_result ir on ir.capture_id = c.id
      where si.child_id = ${id}::uuid and c.superseded_by is null
        and not exists (select 1 from answer_left_out x where x.item_result_id = ir.id)),
    went as (
      -- each signed-off answer once, whatever its question tests (answer_placed); a note with no skill set is no answer
      select min(a.observed_at)::text as first, max(a.observed_at)::text as last,
             count(*) filter (where a.correct)::int as right,
             count(*) filter (where a.correct = false and coalesce(ir.working_shown, 'none') = 'none')::int as wrong,
             count(*) filter (where a.correct = false and coalesce(ir.working_shown, 'none') <> 'none')::int as wrong_working,
             count(*) filter (where a.correct is null)::int as blank,
             count(*) filter (where a.item_result_id is null)::int as in_class
      from answer_placed a
      left join item_result ir on ir.id = a.item_result_id
      left join capture c on c.id = ir.capture_id
      where a.child_id = ${id}::uuid and a.confirmed_by is not null and (c.id is null or c.superseded_by is null)
        and (a.item_result_id is not null or a.placed_rung is not null))
    select * from read, went`;
  return c;
}

/** How far the map reaches: every skill set of the child's grade, and in each lane the one step before it and the one
 *  step after it on the ladder — where the child is, what it stands on and what comes next — and any skill set the
 *  child has answers on, wherever it sits. */
export function around(nodes: MapNode[], me: number): MapNode[] {
  const g = (n: MapNode) => n.grade_ord;
  const answered = (n: MapNode) =>
    n.state !== null || n.right + n.wrong + n.wrong_working + n.blank > 0;
  const onLadder = (n: MapNode, grade: number) =>
    nodes.filter(
      (m) => m.lane === n.lane && m.ladder_order !== null && g(m) === grade,
    );
  return nodes.filter((n) => {
    if (g(n) === me || answered(n)) return true;
    if (g(n) === me - 1) return onLadder(n, me - 1).at(-1)?.code === n.code;
    if (g(n) === me + 1) return onLadder(n, me + 1)[0]?.code === n.code;
    return false;
  });
}

export type Placed = MapNode & { x: number; y: number };
export type Edge = { from: string; to: string };

/** Where each skill set sits on the map: a column per grade, a row per lane; within a lane and grade the ladder's
 *  order. An arrow joins each skill set on the ladder to the next one up its lane — the order the school teaches them
 *  in (`skill_set.ladder_order`); there is no table of prerequisites, so no other edge is drawn. */
export function layout(nodes: MapNode[]) {
  const bands = [...new Map(nodes.map((n) => [n.band, n.grade_ord]))].sort(([, a], [, b]) => a - b).map(([b]) => b);
  const lanes = [...new Set(nodes.map((n) => n.lane))];
  const col = (b: string) => bands.indexOf(b);
  const slots = Object.fromEntries(bands.map((b) => [b, 0]));
  for (const lane of lanes)
    for (const b of bands)
      slots[b] = Math.max(
        slots[b],
        nodes.filter((n) => n.lane === lane && n.band === b).length,
      );
  const start = bands.map((_, i) =>
    bands.slice(0, i).reduce((s, b) => s + slots[b], 0),
  );
  const placed: Placed[] = [];
  const edges: Edge[] = [];
  lanes.forEach((lane, y) => {
    const mine = nodes.filter((n) => n.lane === lane);
    bands.forEach((b) =>
      mine
        .filter((n) => n.band === b)
        .forEach((n, k) => placed.push({ ...n, x: start[col(b)] + k, y })),
    );
    // only the ladder's own order: a skill set with no place on it (missing digits, equality) is drawn, never joined
    const ladder = mine.filter((n) => n.ladder_order !== null);
    for (let k = 1; k < ladder.length; k++)
      edges.push({ from: ladder[k - 1].code, to: ladder[k].code });
  });
  const columns = bands.map((b, i) => ({
    band: b,
    name: nodes.find((n) => n.band === b)!.grade_name,
    from: start[i],
    width: slots[b],
  }));
  return {
    placed,
    edges,
    lanes: lanes.map((l) => nodes.find((n) => n.lane === l)!.lane_name),
    columns,
  };
}
