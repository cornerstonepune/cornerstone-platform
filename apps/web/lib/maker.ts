import { DatabaseSlow, deadline, PAGE_WAIT_MS } from "./deadline";
import { EngineDown, engineSend } from "./engine";
import { readArea, readDraw, type Area } from "./next-paper";
import { type CountedSkillSet, type Difficulty, gradeOf, type Grades, levelsOf, type SkillSet, usesLevel } from "./queries";

// The maker (goals/m3-the-maker.yaml): papers for any children of one class at once. The engine draws, checks and
// prints them (`w2_print/maker.py`); this reads the educator's choices from the form or the address and asks it.

/** What a paper is, in the school's words: its kind, its name, and one line on what it is for. */
export const KINDS: [string, string, string][] = [
  ["practice", "Class practice", "Sat in class, to practise."],
  ["assessment", "Class assessment", "Sat in class, to see what is secure."],
  ["evaluation", "Evaluation", "Sat in class, the term\u2019s evaluation."],
  ["focus", "Home assessment", "Sent home. Made again, the newest is the week\u2019s."],
];

/** The three ways to make them. Nimish, 2026-09-30: "the same skill paper for multiple children", "individual papers
 *  for each child", "choose the right skill and the grade level, and then choose the children and generate different
 *  questions". */
export const WAYS: [string, string, string][] = [
  ["each", "Same skill, different questions", "You choose the skill and level; each child gets questions of their own, no two sharing one."],
  ["same", "One paper for all", "You choose the skill and level; every child gets the same questions."],
  ["own", "Each child's own next step", "The engine picks each child's skill and level from their checked answers; you can change any child."],
];

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What an educator put in place of a child's own next step. No length: a changed child's paper is as long as a home
 *  paper, which is the engine's `assemble.items_per_sheet` row, not a number of the website's (code review,
 *  2026-09-30). */
export type Change = { skill_set: string; level: string };

export type Batch = {
  section: string;
  week: string;
  kind: string;
  way: string;
  children: string[];
  areas: Area[];
  changed: Record<string, Change[]>;
  /** "Different questions": every paper drawn again, making nothing (goals/preview-before-print.yaml); 0 the first */
  draw: number;
  /** The educator's own name for the papers, printed at their top in place of the kind's (ADR 0249); none prints the kind */
  title?: string;
};

/** The batch a form or an address describes — `class`, `kind`, `way`, the children `c`, the areas as whole `a`
 *  (skill~level~n) or as the form's lines `s` (skill~level) and `n`, and each changed child `x` (child~skill~level)
 *  — or null while the class, kind or way is missing. */
/** The most letters a paper's own name has: one line at the top of the page (the engine's OWN_TITLE_MAX). */
export const OWN_TITLE_MAX = 60;
/** A paper's own name as the form gave it, on one line, or undefined. */
export const ownTitle = (v: string | undefined) => (v ?? "").split(/\s+/).filter(Boolean).join(" ").slice(0, OWN_TITLE_MAX) || undefined;

export function readBatch(get: (k: string) => string[], week: string): Batch | null {
  const section = get("class")[0] ?? "";
  const kind = get("kind")[0] ?? "";
  const way = get("way")[0] ?? "";
  if (!section || !KINDS.some(([k]) => k === kind) || !WAYS.some(([w]) => w === way)) return null;
  const n = get("n");
  const areas = [...get("a").map(readArea), ...get("s").map((v, i) => (v && n[i] ? readArea(`${v}~${n[i]}`) : null))];
  const changed: Record<string, Change[]> = {};
  for (const x of get("x")) {
    const [child, skill_set, level] = x.split("~");
    if (UUID.test(child ?? "") && skill_set && level) changed[child] = [{ skill_set, level }];
  }
  const batch: Batch = {
    section,
    week,
    kind,
    way,
    children: [],
    areas: way === "own" ? [] : areas.filter((a): a is Area => !!a),
    changed: way === "own" ? changed : {},
    draw: readDraw(get("draw")[0]),
    ...(ownTitle(get("title")[0]) ? { title: ownTitle(get("title")[0]) } : {}),
  };
  return forChildren(batch, get("c").filter((c) => UUID.test(c)));
}

/** The batch for these children, with only their changes: a change kept for a child no longer ticked made the engine
 *  refuse the whole plan (code review, 2026-09-30). */
export function forChildren(b: Batch, children: string[]): Batch {
  return { ...b, children, changed: Object.fromEntries(Object.entries(b.changed).filter(([c]) => children.includes(c))) };
}

/** The batch as the address carries it, so a page, a form and a redirect all say the same thing. */
export function batchQuery(b: Batch): URLSearchParams {
  // `of` says these children were picked in this class: without it, a refused batch came back with every child of the
  // class ticked, and was planned for them all (code review, 2026-09-30)
  const q = new URLSearchParams({ class: b.section, of: b.section, kind: b.kind, way: b.way, picked: "1" });
  for (const c of b.children) q.append("c", c);
  for (const a of b.areas) q.append("a", `${a.skill_set}~${a.level}~${a.n}`);
  for (const [c, [a]] of Object.entries(b.changed)) q.append("x", `${c}~${a.skill_set}~${a.level}`);
  if (b.draw) q.set("draw", String(b.draw));
  if (b.title) q.set("title", b.title);
  return q;
}

export type PlannedPaper = {
  child_id: string;
  roll_no: string;
  chosen: "graph" | "educator";
  n: number;
  areas: {
    skill_set: string;
    name: string;
    level: string;
    why: string;
    /** How many of its questions the children were given lately: taken only when fresh ones ran out (goals/l6). */
    seen_before: number;
    questions: { item_key: string; text: string }[];
  }[];
};

/** The one line a paper says when it repeats questions (goals/l6-a-paper-is-always-made.yaml); nothing when it does not. */
export function repeatWords(areas: { seen_before?: number }[]): string | null {
  const n = areas.reduce((t, a) => t + (a.seen_before ?? 0), 0);
  if (!n) return null;
  return `${n} of these ${n === 1 ? "question was" : "questions were"} seen before: the bank had no more fresh ones.`;
}
/** `seen`: the engine's code for the papers shown, which making them names back, so they print as shown. */
export type MakerPlan = { papers: PlannedPaper[]; refused: { child_id: string; roll_no: string; why: string }[]; seen: string };

/** What the papers would hold, child by child, and each child whose paper cannot be made with why; or, when the
 *  batch cannot be made at all — or the engine does not answer in time — why, in words, on the maker itself rather
 *  than an error page in its place (code review, 2026-09-30). Nothing is written. */
export async function planBatch(b: Batch): Promise<{ plan: MakerPlan } | { refused: string }> {
  try {
    const res = await deadline(engineSend("/papers/plan", b));
    if (res.ok) return { plan: (await res.json()) as MakerPlan };
    return { refused: await refusal(res, `The engine refused (${res.status}).`) };
  } catch (e) {
    if (e instanceof DatabaseSlow) {
      return { refused: `The engine did not answer within ${PAGE_WAIT_MS / 1000} seconds. Nothing was made; see the papers again in a moment.` };
    }
    if (e instanceof EngineDown) return { refused: `${e.message} Nothing was made.` };
    throw e;
  }
}

export type Made = { qrs: string[]; already: boolean };

/** The papers made and approved in `by`'s name, exactly the papers shown (`seen`) — once for this form's `once`,
 *  however often it is sent — or why not: a batch whose questions changed since it was shown prints nothing.
 *  `unsure` when the engine did not answer: it may have made them after the website stopped waiting, so the same form
 *  is offered again, which makes them once or shows them made (code review, 2026-09-30). */
export async function makeBatch(b: Batch, by: string, once: string, seen: string, approve = true): Promise<{ made: Made } | { why: string; unsure: boolean }> {
  let res: Response;
  try {
    res = await engineSend("/papers/make", { ...b, by, once, seen, ...(approve ? {} : { approve: false }) });
  } catch (e) {
    if (!(e instanceof EngineDown)) throw e;
    const why = `${e.message} It may only have been slow, and made them: make them again with this same form, which never makes them twice, or look in Papers.`;
    return { why, unsure: true };
  }
  if (!res.ok) return { why: await refusal(res, `The engine refused (${res.status}); nothing was printed.`), unsure: false };
  return { made: (await res.json()) as Made };
}

async function refusal(res: Response, otherwise: string): Promise<string> {
  const detail = ((await res.json().catch(() => ({}))) as { detail?: unknown }).detail;
  return typeof detail === "string" ? detail : otherwise;
}

/** A class's default assessment on a topic (goals/ui2-assessments.yaml): the topic's skills at the class's grade, in
 *  the ladder's order and as many as a paper has lines, each at `usual` where it has it, else its first level, the
 *  paper's length shared between them — as whole areas, `skill~level~n`, which the educator then sees and can change.
 *  Nimish, 2026-10-11: "I can choose a class, I can choose the topic, and then it generates the default assessments". */
export function topicLines(g: Grades, sets: SkillSet[], topic: string, band: string, length: number | null, lines: number, usual: string): string[] {
  const here = sets.filter((x) => x.topic_code === topic && x.band === band).slice(0, lines);
  if (!here.length || !length) return [];
  const each = Math.max(1, Math.round(length / here.length));
  // the usual level (`level.usual`) where the class's grade uses it, else the first level it uses (goals/f1e-the-grade-plan.yaml)
  return here.flatMap((x) => {
    const usable = levelsOf(x).filter((d) => usesLevel(g, x, d, band));
    return usable.length ? [`${x.code}~${usable.includes(usual) ? usual : usable[0]}~${each}`] : [];
  });
}

/** A level as a maker line offers it: how many questions the bank holds at it, and its grade where that is above the
 *  class's. */
export type LineLevel = { level: Difficulty; n: number; above: string | null };
/** A skill as a maker line offers it; `note` says a grade above the class's, or that the class was not taught it. */
export type LineSkill = { code: string; name: string; note: string; objectives: string | null; levels: LineLevel[] };
/** A topic with every skill in it, and the lines choosing the topic alone fills (`topicLines`), as `skill~level~n`. */
export type LineTopic = { code: string; name: string; skills: LineSkill[]; fill: string[] };

/** Every topic, each with every skill in it, for a class of `band` (goals/l7-a-line-is-topic-skill-level-number.yaml,
 *  ADR 0081): an educator may choose any of them, taught in the class or not, whatever the grade. The skills the
 *  class's grade uses come first. `sets` are every skill set, each saying whether the class was taught it. */
export function lineTopics(g: Grades, sets: CountedSkillSet[], band: string, length: number | null, lines: number, usual: string): LineTopic[] {
  const topics = new Map<string, { name: string; ord: number }>();
  for (const x of sets) if (x.topic_code && !topics.has(x.topic_code)) topics.set(x.topic_code, { name: x.topic_name ?? x.topic_code, ord: x.topic_ord ?? 0 });
  const usable = (x: SkillSet) => levelsOf(x).some((d) => usesLevel(g, x, d, band));
  const lowest = (x: SkillSet) => levelsOf(x).map((d) => gradeOf(x, d)).sort((a, b) => g.ord(a) - g.ord(b))[0];
  const taught = sets.filter((x) => x.taught);
  return [...topics.entries()]
    .sort(([, a], [, b]) => a.ord - b.ord)
    .map(([code, t]) => {
      const here = sets.filter((x) => x.topic_code === code && levelsOf(x).length);
      const skills = [...here.filter(usable), ...here.filter((x) => !usable(x))].map((x) => ({
        code: x.code,
        name: x.name,
        objectives: x.objectives,
        note: [usable(x) ? "" : g.name(lowest(x)), x.taught ? "" : "not taught yet"].filter(Boolean).join(" · "),
        levels: levelsOf(x).map((d) => ({ level: d, n: x.counts[d] ?? 0, above: usesLevel(g, x, d, band) ? null : g.name(gradeOf(x, d)) })),
      }));
      return { code, name: t.name, skills, fill: topicLines(g, taught, code, band, length, lines, usual) };
    });
}
