import map from "../../../workflows.json";

// The map of the engine (`workflows.json` at the top of the repository), read as it is committed — the
// same file `packages/engine/tests/test_layout.py` holds the code to, so this page cannot draw a step,
// a file or a connection the code does not have.
export type Step = {
  code: string;
  workflow: string;
  name: string;
  does: string;
  who: string;
  built: "live" | "partly" | "not built";
  takes: string[];
  gives: string[];
  files: string[];
  commands: string[];
  screens: string[];
  subject: { any: boolean; note: string };
};
export type Workflow = { code: string; name: string; folder: string | null; does: string; steps: string[] };
export type Shared = { code: string; name: string; does: string; folder: string; files?: string[]; subject: { any: boolean; note: string } };
export type Handover = { from: string; to: string; why: string };

export const WORKFLOWS = map.workflows as Workflow[];
export const STEPS = map.steps as Step[];
export const SHARED = map.shared as Shared[];
export const HANDOVERS = map.handovers as Handover[];

// Each step's live number: what that step has actually produced, read from the database now. A step the
// map says is not built has none — nothing is invented for it.
export type Measure = { n: number; words: string; when: string | null };

// Where a step's output goes: every later step that takes something this step gives.
export function handsOnTo(step: Step): Step[] {
  return STEPS.filter((s) => s.code !== step.code && s.takes.some((t) => step.gives.includes(t)));
}
