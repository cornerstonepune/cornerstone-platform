import { unstable_cache } from "next/cache";
import { sql } from "./db";
import { levels } from "./levels";

// What each colour means, and the check that places a child the colours cannot yet say anything about
// (goals/u11-colours-said.yaml). Nimish, 2026-09-30: "The clarity of what each of the colors means has not been very
// clearly mentioned. How do we classify students across different tiers?" The numbers are the rows
// `rebuild_child_skill_state` decides a state by, read here so the words on the page are always the rule in force.

export type ColourRules = {
  /** Answers a skill needs before it has a colour at all (`state.min_events`). */
  minAnswers: number;
  /** School days a level's latest answers must span before it is green (`state.min_days`). */
  minDays: number;
  /** The latest answers at a level its colour is read from (`state.window_answers`). */
  window: number;
  /** Times a mistake shows in them to be red (`state.repeat_min`). */
  repeatMin: number;
  /** Days after which a later paper must hold again for green (`state.recheck_days`). */
  recheckDays: number;
  /** The share right from which a skill is green (`next_sheet.promote_at`), and under which it is red. */
  promote: number;
  demote: number;
  /** The level each grade starts at when a child has too little work to go on (`prescribe.band_default`). */
  levels: Record<string, string>;
  /** Questions in a check that places a child: enough for the colour to be decided, and for the green share to show
   *  (five for four in five). */
  checkSize: number;
  /** The school's levels, easiest first (`difficulty`). */
  order: string[];
};

/** Seeded rules, kept 5 minutes across requests (19 Dec 2026: every child page asked for them; live database short of memory). */
export const colourRules = unstable_cache(colourRulesNow, ["colour-rules"], { revalidate: 300 });

async function colourRulesNow(): Promise<ColourRules> {
  const [[r], { order }] = await Promise.all([sql<{ min_events: number; min_days: number; window: number; repeat_min: number; recheck: number; promote: number; demote: number; levels: Record<string, string> }[]>`
    select (select value::numeric from config where key = 'state.min_events')::float as min_events,
           (select value::numeric from config where key = 'state.min_days')::float as min_days,
           (select value::numeric from config where key = 'state.window_answers')::float as window,
           (select value::numeric from config where key = 'state.repeat_min')::float as repeat_min,
           (select value::numeric from config where key = 'state.recheck_days')::float as recheck,
           (select value::numeric from config where key = 'next_sheet.promote_at')::float as promote,
           (select value::numeric from config where key = 'next_sheet.demote_below')::float as demote,
           coalesce((select value from config where key = 'prescribe.band_default'), '{}'::jsonb) as levels`, levels()]);
  // the fewest answers in which the green share can show: 1 wrong in 5 is 80%; taken to six places before the ceiling, as 1/(1−0.8)
  // is 5.000000000000001 in floating point
  const forShare = Math.ceil(Number((1 / (1 - r.promote)).toFixed(6)));
  return {
    minAnswers: r.min_events,
    minDays: r.min_days,
    window: r.window,
    repeatMin: r.repeat_min,
    recheckDays: r.recheck,
    promote: r.promote,
    demote: r.demote,
    levels: r.levels,
    checkSize: Math.max(r.min_events, forShare),
    order,
  };
}

/** The level a check on a skill is set at for a grade: the grade's starting level where the skill has it, else the
 *  skill's easiest. */
export function checkLevel(rules: ColourRules, band: string, defined: string[]): string {
  const start = rules.levels[band];
  return start && defined.includes(start) ? start : (rules.order.find((l) => defined.includes(l)) ?? start ?? rules.order[0]);
}

/** One line of a check: a skill, its level, how many questions. */
export type Area = { skill: string; level: string; n: number };

/** Where the maker opens with a check already chosen: a class assessment, the same skills and levels for each child,
 *  different questions each (goals/m3-the-maker.yaml) — one skill, or a child's first check of up to three
 *  (goals/ux4-class-and-child.yaml). */
export function checkHref(section: string, children: string[], areas: Area[]): string {
  const q = new URLSearchParams({ class: section, picked: "1", of: section, kind: "assessment", way: "each" });
  for (const c of children) q.append("c", c);
  for (const a of areas) q.append("a", `${a.skill}~${a.level}~${a.n}`);
  return `/children/assessments?make=each&${q}`;
}
