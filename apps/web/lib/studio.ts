// The Curriculum Studio's reads (#1391, ADR 0211): the builds come from the engine's `GET /studio/builds` (one row per subject + grade +
// source, each with its chain of steps and gates and what each made); this file only says, from those counts, where a build is. The page
// adds the names (subject, grade, framework) the school's own tables hold. Nothing here re-reads the curriculum tables.
import { sql, TENANT_SLUG } from "./db";
import { engineGet, EngineDown } from "./engine";

export type StepKind = "code" | "ai" | "person" | "gate";
export type Step = { key: string; ord: number; name: string; kind: StepKind; count: number | null; run?: StepRun | null };
export type Build = {
  id: string;
  subject: string;
  grade: string;
  source_kind: string;
  source_ref: string;
  strands: string[];
  started_at: string;
  steps: Step[];
  /** What the build's Studio runs have cost, in rupees (each run's calls, kept on its flow_run). */
  spent_inr?: number;
  /** The member of staff named to sign the subject's gates (config `curriculum.signer.<subject>`), or null where none is named. */
  signer?: string | null;
};
/** The month's Studio spend and each campaign the Studio's steps spend from, with its cap; the person and the roles they hold today. */
export type Home = {
  builds: Build[];
  spend: { month_inr: number; caps: { campaign: string; cap_inr: number; spent_inr: number }[] };
  me: { id: string; roles: string[] };
};

/** The Studio's home as the engine gives it for `actor` (the signed-in person's email; the engine checks the `curriculum` right). */
export async function home(actor: string): Promise<Home> {
  const res = await engineGet(`/studio/builds?actor=${encodeURIComponent(actor)}`);
  if (!res.ok) throw new EngineDown("The engine could not give the Studio's builds. Try again in a minute.");
  const all = (await res.json()) as Home;
  return { ...all, builds: all.builds.map((b) => ({ ...b, steps: b.steps.map((x) => ({ ...x, name: stepWords(x.name) })) })) };
}

/** The role that answers a step a person does, and signs a gate where the school has named no signer. */
export const LEAD_ROLE = "curriculum_lead";

/** Whether a build's wait is the signed-in person's: a person's step waits on the Curriculum lead; a gate on the subject's named signer, or
 *  on the Curriculum lead where none is named. The machine's waits are nobody's. */
export function waitsOn(me: Home["me"], b: Pick<Build, "signer">, waiting: Waiting | null): boolean {
  if (waiting === "Curriculum lead") return me.roles.includes(LEAD_ROLE);
  if (waiting === "Signer") return b.signer ? b.signer === me.id : me.roles.includes(LEAD_ROLE);
  return false;
}

/** A gate said as what it is: "Gate 1" is a builder's word for the first time a person signs. */
export const stepWords = (name: string) => name.replace(/^Gate 1$/, "First signature").replace(/^Gate 2$/, "Second signature");

/** Who a build waits on: the system for a code or AI step, the Curriculum lead for a person's step, the signer at a gate. */
export type Waiting = "The system" | "Curriculum lead" | "Signer";
export type StepState = "done" | "running" | "waiting" | "queued";
export type Where = { now: Step | null; waiting: Waiting | null; states: StepState[]; done: number; running: Step | null };

/** Where a build is, read from its counts and runs: a step that made something is done, and so is a step that makes no rows (a person's
 *  pick, a step with no table yet) once a later step has made something. The first step not done is where it is now: waiting on a person at
 *  a person's step or a gate, queued for the machine otherwise. A step whose latest run is going is running, whatever its counts. */
export function whereIs(steps: readonly Step[]): Where {
  const made = steps.map((s) => (s.count ?? 0) > 0);
  const done = steps.map((s, i) => made[i] || (s.count == null && made.slice(i + 1).some(Boolean)));
  const at = done.indexOf(false);
  const now = at < 0 ? null : steps[at];
  const waiting: Waiting | null = !now ? null : now.kind === "gate" ? "Signer" : now.kind === "person" ? "Curriculum lead" : "The system";
  const going = steps.map((s) => s.run?.state === "running");
  return {
    now,
    waiting,
    states: steps.map((_, i) => (going[i] ? "running" : done[i] ? "done" : i === at && waiting !== "The system" ? "waiting" : "queued")),
    done: done.filter(Boolean).length,
    running: steps.find((_, i) => going[i]) ?? null,
  };
}

/** What a step made, by its key in the chain (ADR 0195's order: `objectives`, `lessons`, ...): its count, or null when it makes no rows. */
export const madeBy = (b: Build, key: string): number | null => b.steps.find((s) => s.key === key)?.count ?? null;

/** The names a build's codes are said by: each subject's and each framework's, from the school's own tables. */
export async function names(): Promise<{ subject: Map<string, string>; source: Map<string, string> }> {
  const [subjects, frameworks] = await Promise.all([
    sql<{ code: string; name: string }[]>`select code, coalesce(label, name) as name from subject where tenant_id = (select id from tenant where slug = ${TENANT_SLUG})`,
    sql<{ code: string; name: string }[]>`select code, name from framework where tenant_id = (select id from tenant where slug = ${TENANT_SLUG})`,
  ]);
  return { subject: new Map(subjects.map((s) => [s.code, s.name])), source: new Map(frameworks.map((f) => [f.code, f.name])) };
}

/** One row a step wrote (its Answers tab) or a link it made (its Mappings tab), as the engine gives it. */
export type Row = Record<string, string | number | boolean | string[] | null>;
/** One step of one build with its tabs (`GET /studio/builds/{id}`): what it wrote, the links it made, its prompt, its fixes. */
export type RunStep = Step & {
  accuracy?: number | null;
  /** An AI step's kept share by the prompt version that made its rows (null: a version the rows do not record). */
  by_version?: { version: string | null; made: number; kept: number; accuracy: number }[];
  answers: Row[] | null;
  mappings?: Row[] | null;
  fixes?: Row[];
  /** The words an AI step runs on (its purpose's active version, else the newest), or null for a step that runs on no prompt. */
  prompt?: { purpose: string; version: number; active: boolean; text: string; model: string } | null;
  /** The step's latest run from the Studio (#1393), or null: a `flow_run` the engine works in the background. */
  run?: StepRun | null;
  /** Whether its prompt is a locked core plus a subject sheet, changed on the step's prompt page (#1395). */
  sheet?: boolean;
  /** Step 6 only: the objectives whose lesson the checker refused, each with its reason. */
  refused?: Row[];
};
/** A step's latest run: `stalled` is a run still marked running with no sign of life past the threshold; `why` says in plain words why it
 *  stopped (the raw error stays on its flow_run row). */
export type StepRun = { id: string; state: "running" | "paused" | "done" | "error" | "stalled"; done: number; why: string | null };
export type Run = Omit<Build, "steps"> & { steps: RunStep[] };

/** One build as the engine gives it for `actor` (who must hold the `curriculum` right); null when the school has no such build. */
export async function run(actor: string, id: string): Promise<Run | null> {
  const res = await engineGet(`/studio/builds/${encodeURIComponent(id)}?actor=${encodeURIComponent(actor)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new EngineDown("The engine could not give this curriculum. Try again in a minute.");
  const { build } = (await res.json()) as { build: Run };
  return { ...build, steps: build.steps.map((x) => ({ ...x, name: stepWords(x.name) })) };
}

/** "AI kept as is n%": the share of an AI step's rows no person fixed, or null for a code or person's step and where it made none. */
export const kept = (s: { accuracy?: number | null }): string | null => (s.accuracy == null ? null : `AI kept as is ${percent(s.accuracy)}`);
export const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** A step's kind in the chain's words: code, AI, you (a person's step) or gate. */
export const KIND_WORDS: Record<StepKind, string> = { code: "automatic", ai: "AI", person: "you", gate: "sign-off" };

/** What running a step (or only the rows named) would do and cost, priced by the engine's code before anything is spent; null for a step
 *  the Studio does not run (a gate, a person's step) or cannot price (a grade outside the school's scope). */
export type Estimate = { items: number; rupees: number; worst_rupees: number };
export async function estimate(actor: string, id: string, step: string, only?: string): Promise<Estimate | null> {
  const q = new URLSearchParams({ actor, ...(only ? { only } : {}) });
  const res = await engineGet(`/studio/builds/${encodeURIComponent(id)}/steps/${encodeURIComponent(step)}/estimate?${q}`);
  if (res.status === 400 || res.status === 409) return null;
  if (!res.ok) throw new EngineDown("The engine could not price this step. Try again in a minute.");
  return ((await res.json()) as { estimate: Estimate }).estimate;
}

/** Rupees as a person reads a price: whole rupees, always up, so a price is never less than it will be. */
export const rupees = (n: number): string => `₹${Math.ceil(n).toLocaleString("en-IN")}`;

/** One lesson of a build as the engine gives it (#1396, `GET /studio/builds/{id}/lessons/{code}`): its three parts in order, code's checks
 *  over its words as they stand, the checker's note, its objective's questions at each level, where it waits and its signatures. */
export type LessonPart = { part: "engage" | "understand" | "connect"; minutes: number | null; steps: string[] };
export type LessonCheck = { name: string; ok: boolean; says: string };
export type Signing = {
  /** ADR 0200's setting: the named signer alone (`pre_educator`), or an educator then the signer's countersign. */
  mode: "pre_educator" | "educator_then_countersign";
  signer: string | null;
  next: "sign" | "countersign" | null;
  can_sign: boolean;
  /** The version a person reads (one more for each fix), and `seen`, the lesson's fingerprint: any change since, by anyone, refuses. */
  version: number;
  seen: string;
  signed_by: string | null;
  signed_at: string | null;
  countersigned_by: string | null;
  countersigned_at: string | null;
};
export type Lesson = {
  code: string;
  build: string;
  subject: string;
  grade: string;
  lo: string;
  objective: string;
  old_names: string[];
  unit: string;
  unit_title: string;
  title: string;
  outcome: string;
  engage_kind: string;
  parts: LessonPart[];
  misconception: string;
  response: string;
  materials: string[];
  minutes: number;
  status: string;
  pre_educator: boolean;
  checks: LessonCheck[];
  /** Who checked it; the checker keeps no note, so none is shown. */
  checker: { by: string } | null;
  questions: { level: string; count: number; example: string | null }[];
  queue: { waiting: number; at: number | null; oldest_days: number | null; previous: string | null; next: string | null };
  signing: Signing;
};

/** Lesson `code` of build `id` for `actor` (who must hold the `curriculum` right); null when it is not a lesson of that build, "refused"
 *  when the engine refuses the person (403), which the page shows as a refusal, never as the engine being down. */
export async function lesson(actor: string, id: string, code: string): Promise<Lesson | null | "refused"> {
  const res = await engineGet(`/studio/builds/${encodeURIComponent(id)}/lessons/${encodeURIComponent(code)}?actor=${encodeURIComponent(actor)}`);
  if (res.status === 404) return null;
  if (res.status === 403) return "refused";
  if (!res.ok) throw new EngineDown("The engine could not give this lesson. Try again in a minute.");
  return ((await res.json()) as { lesson: Lesson }).lesson;
}

/** What Start a curriculum offers (#1397, drawing s2), all from the school's rows (`GET /studio/library`): its subjects and grades, the
 *  subject's frameworks in the library (each with its statements, the levels the grade uses and how many statements that is), the chosen
 *  framework's strands at those levels, and the subject and grade's own objectives and units. */
export type Library = {
  subjects: { code: string; name: string }[];
  grades: { code: string; name: string }[];
  frameworks: { code: string; name: string; statements: number; levels: string[]; at_grade: number }[];
  strands: { strand: string; codes: string[]; statements: number; objectives: number }[];
  own: { objectives: number; units: number };
};
export async function library(actor: string, subject: string, grade: string, framework: string): Promise<Library> {
  const q = new URLSearchParams({ actor, subject, grade, framework });
  const res = await engineGet(`/studio/library?${q}`);
  if (!res.ok) throw new EngineDown("The engine could not give the school's library. Try again in a minute.");
  return (await res.json()) as Library;
}

/** A start's choice: subject, grade, source (`framework` with its code, or the school's own `objectives`) and the strands (none: all). */
export type Choice = { subject: string; grade: string; source_kind: "framework" | "objectives"; source_ref: string; strands: string[] };
/** What Start would run, steps 3 to 5, priced by the engine's code before anything is made, and each campaign the steps spend from: its cap,
 *  its spend so far and the worst case of all the steps that spend from it, added up, which is what Start is refused on. */
export type StartCap = { campaign: string; cap_inr: number; spent_inr: number; worst_inr: number };
export type StartEstimate = { steps: (Estimate & { step: string })[]; rupees: number; worst_rupees: number; statements: number; caps: StartCap[] };
export async function startEstimate(actor: string, c: Choice): Promise<StartEstimate | null> {
  const q = new URLSearchParams({ actor, subject: c.subject, grade: c.grade, source_kind: c.source_kind, source_ref: c.source_ref });
  for (const s of c.strands) q.append("strands", s);
  const res = await engineGet(`/studio/start/estimate?${q}`);
  if (res.status === 400 || res.status === 409) return null;
  if (!res.ok) throw new EngineDown("The engine could not price this start. Try again in a minute.");
  return ((await res.json()) as { estimate: StartEstimate }).estimate;
}

/** A step's prompt for a build's subject (#1395, drawing s4, `GET /studio/builds/{id}/prompts/{step}`): the locked core with its slot, the
 *  subject's sheet versions newest first (each with its last score and the bars it fell short of, and how much of the work made under it
 *  educators edited), the bars, the test cases, the code-priced worst cost of a score and of a try, the last try's outputs, and the
 *  subject's other AI steps with their live sheet. Every number is the engine's. */
export type SheetRun = {
  id: string;
  /** `stalled`: still marked running with no sign of life past the Studio's threshold; it no longer holds its version. */
  state: "running" | "done" | "error" | "stalled";
  version: number;
  at: string;
  cost_inr: number | null;
  why?: string | null;
  scores?: Record<string, number>;
  short?: string[];
  outputs?: { about: string; ok: boolean; words: string; more: string; faults: string[] }[];
};
export type SheetVersion = {
  version: number;
  text: string;
  active: boolean;
  made_by: string | null;
  at: string;
  score: SheetRun | null;
  /** Of the work made under the version, how much educators changed; `by_time`: rows that name no sheet version, placed by when they were
   *  made (the version live then). */
  edited: { made: number; edited: number; share: number | null; by_time: number } | null;
};
export type PromptPage = {
  build: string;
  subject: string;
  subject_name: string;
  grade: string;
  step: { key: string; name: string; purpose: string; sheet_purpose: string; writer: string };
  core: string;
  /** The cores a score here is made against ({purpose: {version, sha}}); a score of other cores cannot go live. */
  core_mark: Record<string, { version: number; sha: string }>;
  slot: string;
  versions: SheetVersion[];
  bars: Record<string, number>;
  /** A skill's cases (the held half, as `engine skill eval` scores), or step 4's statements its matcher is scored against. */
  cases: { good: number; planted: number; smoke: number } | { reference: number } | null;
  score_price: number | null;
  try_price: number | null;
  /** How many items a try writes for and what they are; null for a step that is scored, not tried. */
  tries: { count: number; of: string } | null;
  tried: SheetRun | null;
  others: { key: string; name: string; purpose: string; live: number | null }[];
};
/** The prompt page for `actor`; null for a build the school does not have or a step whose prompt has no subject sheet. */
export async function promptPage(actor: string, id: string, step: string): Promise<PromptPage | null> {
  const res = await engineGet(`/studio/builds/${encodeURIComponent(id)}/prompts/${encodeURIComponent(step)}?actor=${encodeURIComponent(actor)}`);
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new EngineDown("The engine could not give this prompt. Try again in a minute.");
  return ((await res.json()) as { prompt: PromptPage }).prompt;
}
