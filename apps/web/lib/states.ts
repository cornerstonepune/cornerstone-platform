import { unstable_cache } from "next/cache";
import { sql } from "./db";
import type { Rag } from "./rag";

// A child's states and the colours they show in, as the school's rows say them (goals/b0d-states-and-subject-from-tables.yaml,
// ADR 0086): each state's words, colour and order, and every rule about it — whether a next paper works on it, whether it
// has enough answers to say, how severe it is when a skill set takes its worst skill, whether it is ready to move up or
// may be nearly secure. The states are the engine's (`rebuild_child_skill_state`); no page names one.

export type ChildState = {
  code: string;
  words: string;
  colour: Rag;
  needs_work: boolean;
  enough: boolean;
  move_up: boolean;
  nearly: boolean;
  /** How severe it is when a group of skills takes its worst (1 most severe): what a topic or a skill set shows. */
  severity: number;
};

/** A colour's own words. A page says a colour with `count_words` alone, in a key as in a count ("3 secure"), so one
 *  colour is one word everywhere (goals/ux7-phone-and-words.yaml); `words` is the row's older key word. */
export type ColourWords = { words: string; count_words: string };

export type States = {
  list: ChildState[];
  /** A skill's state; a skill with none yet is in the one state of too few answers. */
  of: (code: string | null | undefined) => ChildState;
  colours: Record<Rag, ColourWords>;
  /** A skill's state in words: its own, or, with too few answers to say anything, its colour's — one word for it. */
  say: (code: string | null | undefined) => string;
};

/** Each colour's words, weakest first: the school's setting `state.colours` (the colours themselves are fixed, a rule on
 *  `child_state.colour`). */
export function colourWords() {
  return sql<(ColourWords & { code: Rag })[]>`
    select e ->> 'code' as code, e ->> 'words' as words, e ->> 'count_words' as count_words
    from config c cross join lateral jsonb_array_elements(c.value) with ordinality as x (e, n)
    where c.key = 'state.colours' order by x.n`;
}

// the rows, kept 5 minutes across requests (seeded; 19 Dec 2026: every child page asked for them, live database short of memory)
const statesKept = unstable_cache(
  async () =>
    Promise.all([
      sql<ChildState[]>`select code, words, colour, needs_work, enough, move_up, nearly, severity from child_state order by ord`.then((r) => [...r]),
      colourWords().then((r) => [...r]),
    ]),
  ["child-states"],
  { revalidate: 300 },
);

export async function childStates(): Promise<States> {
  const [list, colours] = await statesKept();
  const by = new Map(list.map((s) => [s.code, s]));
  const fewest = list.find((s) => !s.enough)!;
  const of = (code: string | null | undefined) => (code && by.get(code)) || fewest;
  const said = Object.fromEntries(colours.map((c) => [c.code, { words: c.words, count_words: c.count_words }])) as Record<Rag, ColourWords>;
  return {
    list,
    of,
    colours: said,
    say: (code) => (of(code).enough ? of(code).words : said[of(code).colour].count_words),
  };
}

/** The words a strong skill set is said with: its own state's when that is strong, else those of the strong state that is
 *  not ready to move up (the report card's "secure"). */
export function strongWords(states: States, code: string | null | undefined): string {
  const s = states.of(code);
  const strong = (x: ChildState) => x.enough && !x.needs_work;
  return (strong(s) ? s : states.list.find((x) => strong(x) && !x.move_up)!).words;
}
