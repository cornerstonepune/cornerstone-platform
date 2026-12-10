// The class picture as the page charter's B5 draws it: each child a card coloured by their state on the chosen skill, or on every skill at once,
// and the four stat tiles that count them. Pure: no database, no React, so a plain test can hold every rule. A state is the graph's row
// (`child_skill_state`) read through the school's colour of it (`child_state.colour`, lib/state-scale.ts `colourState`); nothing here decides one.
import { STATES } from "@/components/status-chip";
import { SCALE, colourState, weakestOf, type ScaleState } from "./state-scale";
import { initialsOf } from "./children-view";

export type PictureCell = { colour: string; words: string };
export type PictureKid = { id: string; roll: string; name: string };
export type Card = { id: string; roll: string; first: string; initials: string; state: ScaleState; words: string; seen: boolean };

/** Each child's card on `skill` (a skill code), or on every skill when `skill` is null: the state that most needs the educator among theirs
 *  (lib/state-scale.ts `weakestOf`). The words are the engine's row's own on one skill ("under half right"), the scale's on every skill. */
export function cardsOf(kids: readonly PictureKid[], cells: ReadonlyMap<string, ReadonlyMap<string, PictureCell>>, skill: string | null): Card[] {
  return kids.map((k) => {
    const mine = [...(cells.get(k.id)?.entries() ?? [])].filter(([code]) => skill === null || code === skill).map(([, c]) => c);
    const base = { id: k.id, roll: k.roll, first: k.name.split(/\s+/)[0] ?? "", initials: initialsOf(k.name), seen: mine.length > 0 };
    if (!mine.length) return { ...base, state: SCALE[3], words: STATES[SCALE[3]].words };
    const state = weakestOf(mine.map((c) => colourState(c.colour)));
    const words = skill !== null ? mine[0].words : state === SCALE[3] ? mine[0].words : STATES[state].words;
    return { ...base, state, words };
  });
}

/** The four tiles: how many children are at each place on the scale, in the scale's order. Every child is counted once. */
export function tilesOf(cards: readonly Card[]): { state: ScaleState; n: number }[] {
  return SCALE.map((state) => ({ state, n: cards.filter((c) => c.state === state).length }));
}
