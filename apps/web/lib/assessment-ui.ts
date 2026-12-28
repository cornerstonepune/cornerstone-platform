// What the three assessment screens (UI-4) say about an assessment, from the rows the queries give: where its address is and the chip that says what it waits for. Pure: the steps themselves
// are lib/assessment-steps.ts, and nothing here changes them.
import type { State } from "@/components/status-chip";
import type { Stage } from "./queries-papers";
import { actionOf, type Action, type Counts } from "./assessment-steps";

/** An assessment's address: its key (kind, class, week, set) in one piece. */
export const assessmentHref = (key: string) => `/children/assessments/${encodeURIComponent(key)}`;
/** One child's copy of it, by the Sr. No.; `copy`, its paper code, where the Sr. No. alone names more than one paper. */
export const paperHref = (key: string, roll: string, copy?: string | null) => `${assessmentHref(key)}/${encodeURIComponent(roll)}${copy ? `?copy=${copy}` : ""}`;
/** The paper screen at `screen` with one of its answers in view: the answer names the copy by itself. */
export const answerHref = (screen: string, answer: string) => `${screen.split("?")[0]}?answer=${answer}#a-${answer}`;
type Rolled = { qr: string; roll_no: string | null };
/** The address of the very paper `p`, among the assessment's papers `all`. A Sr. No. is the child's own today, so a child who has since moved
 *  class can share it with a child of this one (live, 25 Dec 2026: "Check 17 answers" opened another child's signed-off paper): there the
 *  address names the copy. */
export const copyHref = (key: string, p: Rolled, all: readonly Rolled[]) =>
  paperHref(key, p.roll_no ?? "", all.some((o) => o.qr !== p.qr && o.roll_no === p.roll_no) ? p.qr : null);

/** One child's report on it. `child` names the child where the Sr. No. alone names two; with it, the Sr. No. in the address is only read by people. */
export const reportHref = (key: string, roll: string, child?: string | null) => `${assessmentHref(key)}/report/${encodeURIComponent(roll)}${child ? `?child=${child}` : ""}`;
type Held = { child_id: string | null; roll_no: string | null };
/** Two children of one assessment hold this paper's Sr. No. */
export const rollShared = (p: Held, all: readonly Held[]) => all.some((o) => o.child_id !== p.child_id && o.roll_no === p.roll_no);
/** The address of the report of the very child who holds `p`, among the assessment's papers `all` (as `copyHref` is for the paper). */
export const childReportHref = (key: string, p: Held, all: readonly Held[]) => reportHref(key, p.roll_no ?? "", rollShared(p, all) ? p.child_id : null);

/** An assessment as the board's address names it in `?open=assessment:<id>` (page charter A2): a short fingerprint of its key (FNV-1a,
 *  eight hex digits), since a key can hold characters an `open=` id does not (a set of chosen areas is written as JSON). The board finds
 *  the row whose key has it; the full page keeps the key itself. */
export function openIdOf(key: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** What an assessment waits for, said as a chip: the state and the words. The same words are the stepper's amber step. */
export function waitsFor(c: Counts, waiting: number): { state: State; words: string; action: Action } {
  const action = actionOf(c, waiting);
  // copies held away are said where they are what the stage no longer waits for: past "With the children"
  const away = c.away ? ` · ${c.away} away` : "";
  switch (action.kind) {
    case "approve":
      return { state: "toApprove", words: "Waits for approval", action };
    case "print":
      return { state: "toApprove", words: "Waits for approval", action };
    case "upload":
      return { state: "withChildren", words: "With the children", action };
    case "reading":
      return { state: "reading", words: `Being read${away}`, action };
    case "check":
      return waiting > 0
        ? { state: "judge", words: `${waiting} answer${waiting === 1 ? "" : "s"} to judge`, action }
        : { state: "toCheck", words: `To check${away}`, action };
    case "signoff":
      return { state: "toSignOff", words: "To sign off", action };
    case "results":
      return { state: "done", words: `Results in${away}`, action };
    default:
      return { state: "replaced", words: "Replaced by a newer one", action };
  }
}

/** The stage filter's choices: the one thing each row waits for, in the words the row says. */
export const STAGE_WORDS: Record<string, string> = {
  approve: "Created, to approve",
  print: "Approved, to print",
  upload: "Printed, to upload",
  reading: "Uploaded, being read",
  check: "Read, to check",
  signoff: "Checked, to sign off",
  results: "Results in",
};

// A stage as a state of the one chip: what waits on a person is red, what waits on something else amber, done is green.
export const STAGE_STATE: Record<Stage, State> = {
  made: "toApprove",
  printed: "withChildren",
  scanned: "toCheck",
  checked: "toSignOff",
  "signed off": "done",
  replaced: "replaced",
};
