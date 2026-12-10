// The Curriculum Studio's reads (#1391, ADR 0211): the builds come from the engine's `GET /studio/builds` (one row per subject + grade +
// source, each with its chain of steps and gates and what each made); this file only says, from those counts, where a build is. The page
// adds the names (subject, grade, framework) the school's own tables hold. Nothing here re-reads the curriculum tables.
import { sql, TENANT_SLUG } from "./db";
import { engineGet, EngineDown } from "./engine";

export type StepKind = "code" | "ai" | "person" | "gate";
export type Step = { key: string; ord: number; name: string; kind: StepKind; count: number | null };
export type Build = { id: string; subject: string; grade: string; source_kind: string; source_ref: string; strands: string[]; started_at: string; steps: Step[] };

/** Every build of the school, as the engine gives them for `actor` (the signed-in person's email; the engine checks the `curriculum` right). */
export async function builds(actor: string): Promise<Build[]> {
  const res = await engineGet(`/studio/builds?actor=${encodeURIComponent(actor)}`);
  if (!res.ok) throw new EngineDown("The engine could not give the Studio's builds. Try again in a minute.");
  return ((await res.json()) as { builds: Build[] }).builds;
}

/** Who a build waits on: the machine for a code or AI step, the Curriculum lead for a person's step, the signer at a gate. */
export type Waiting = "Machine" | "Curriculum lead" | "Signer";
export type StepState = "done" | "waiting" | "queued";
export type Where = { now: Step | null; waiting: Waiting | null; states: StepState[]; done: number };

/** Where a build is, read from its counts alone: a step that made something is done, and so is a step that makes no rows (a person's pick,
 *  a step with no table yet) once a later step has made something. The first step not done is where it is now: waiting on a person at a
 *  person's step or a gate, queued for the machine otherwise. Nothing running is known here (the runs are ticket #1394's). */
export function whereIs(steps: readonly Step[]): Where {
  const made = steps.map((s) => (s.count ?? 0) > 0);
  const done = steps.map((s, i) => made[i] || (s.count == null && made.slice(i + 1).some(Boolean)));
  const at = done.indexOf(false);
  const now = at < 0 ? null : steps[at];
  const waiting: Waiting | null = !now ? null : now.kind === "gate" ? "Signer" : now.kind === "person" ? "Curriculum lead" : "Machine";
  return {
    now,
    waiting,
    states: steps.map((_, i) => (done[i] ? "done" : i === at && waiting !== "Machine" ? "waiting" : "queued")),
    done: done.filter(Boolean).length,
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
  answers: Row[] | null;
  mappings?: Row[] | null;
  fixes?: Row[];
  /** The words an AI step runs on (its purpose's active version, else the newest), or null for a step that runs on no prompt. */
  prompt?: { purpose: string; version: number; active: boolean; text: string; model: string } | null;
  /** The step's latest run from the Studio (#1393), or null: a `flow_run` the engine works in the background. */
  run?: StepRun | null;
  /** Step 6 only: the objectives whose lesson the checker refused, each with its reason. */
  refused?: Row[];
};
export type StepRun = { id: string; state: "running" | "paused" | "done" | "error"; done: number; error: string | null };
export type Run = Omit<Build, "steps"> & { steps: RunStep[] };

/** One build as the engine gives it for `actor` (who must hold the `curriculum` right); null when the school has no such build. */
export async function run(actor: string, id: string): Promise<Run | null> {
  const res = await engineGet(`/studio/builds/${encodeURIComponent(id)}?actor=${encodeURIComponent(actor)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new EngineDown("The engine could not give this curriculum. Try again in a minute.");
  return ((await res.json()) as { build: Run }).build;
}

/** "AI kept as is n%": the share of the machine's rows no person fixed, or null where the step made none. */
export const kept = (s: { accuracy?: number | null }): string | null => (s.accuracy == null ? null : `AI kept as is ${Math.round(s.accuracy * 100)}%`);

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

/** Rupees as a person reads a price: whole rupees, rounded up so a price is never less than it will be. */
export const rupees = (n: number): string => `₹${Math.ceil(n).toLocaleString("en-IN")}`;
