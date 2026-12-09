// The words of Roles and access (ADR 0174), shared by the page, the editor in the browser and the Changes tab: the four "whose records" choices
// (each a few kinds of the database's `role.reach`, checked by the database on every read), and what a change is called. Pure.

export type Reach = "all" | "own" | "none";
export const REACH_WORDS: Record<Reach, string> = { all: "Whole school", own: "Their classes", none: "None" };
export const REACH_ORDER: readonly Reach[] = ["all", "own", "none"];

/** The four choices of the drawing; each sets every kind it names (the kinds `role_reach_shape` allows). */
export const CHOICES = [
  { id: "children", label: "Children's names and classes", kinds: ["children", "enrolment", "consent"] },
  { id: "staff", label: "Staff list, families and fees", kinds: ["staff"] },
  { id: "work", label: "Children's work: papers, answers, notes, reports", kinds: ["papers", "answers", "notes", "learning", "reports"] },
  { id: "looked", label: "Who looked at a child's record", kinds: ["who_looked"] },
] as const;
export type ChoiceId = (typeof CHOICES)[number]["id"];
export type ReachMap = Record<string, string>;

const isReach = (v: string | undefined): v is Reach => v === "all" || v === "own" || v === "none";

/** What a choice reads as, from a role's reach by kind: the first kind it names; none when nothing says. */
export const choiceValue = (reach: ReachMap, id: ChoiceId): Reach => {
  const v = reach[CHOICES.find((c) => c.id === id)!.kinds[0]];
  return isReach(v) ? v : "none";
};

/** The role's own `reach` with the choices that were changed written over it (every kind of each). */
export function reachWith(own: ReachMap, was: Record<ChoiceId, Reach>, now: Record<ChoiceId, Reach>): ReachMap {
  const out = { ...own };
  for (const c of CHOICES) if (now[c.id] !== was[c.id]) for (const k of c.kinds) out[k] = now[c.id];
  return out;
}

type Said = { code: string; label: string };

/** "Receipts: on → off", for each right whose switch moved, in the vocabulary's order. */
export function rightWords(vocab: readonly Said[], before: readonly string[], after: readonly string[]): string[] {
  return vocab.flatMap((r) => {
    const was = before.includes(r.code);
    const is = after.includes(r.code);
    return was === is ? [] : [`${r.label}: ${was ? "on" : "off"} → ${is ? "on" : "off"}`];
  });
}

/** "Children's work: Whole school → None", for each choice whose reach moved (a kind nobody set reads "its default"). */
export function reachWords(before: ReachMap, after: ReachMap): string[] {
  const say = (m: ReachMap, id: ChoiceId) => {
    const v = m[CHOICES.find((c) => c.id === id)!.kinds[0]];
    return isReach(v) ? REACH_WORDS[v] : "its default";
  };
  return CHOICES.flatMap((c) => (say(before, c.id) === say(after, c.id) ? [] : [`${c.label}: ${say(before, c.id)} → ${say(after, c.id)}`]));
}
