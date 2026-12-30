// A chain of steps and gates on one line (the Curriculum Studio, ADR 0211, drawing s1): each step a short bar, each gate a diamond, done
// green, running the action colour, waiting on a person amber, the rest quiet. Small enough for a table cell; the words are the strip's label
// (and each mark's, for a screen reader), never the colour alone.
export type ChainMark = { words: string; gate?: boolean; state: "done" | "running" | "waiting" | "queued" };
const LOOK = { done: "ok", running: "run", waiting: "wait", queued: "quiet" } as const;

export function ChainStrip({ label, marks }: { label: string; marks: readonly ChainMark[] }) {
  return (
    <ol data-block="ChainStrip" data-chain aria-label={label} className="b-chain">
      {marks.map((m) => (
        <li key={m.words} data-state={LOOK[m.state]} data-gate={m.gate ? "" : undefined} title={m.words}>
          <span className="sr-only">{m.words}</span>
        </li>
      ))}
    </ol>
  );
}

// What does a step of the chain (drawing s3): code, a model (AI), a person ("you") or a gate, as a small tag in its own colour beside the
// step's name, always in words.
export type StepKindCode = "code" | "ai" | "person" | "gate";
const KIND_WORDS: Record<StepKindCode, string> = { code: "automatic", ai: "AI", person: "you", gate: "sign-off" };

export function StepKind({ kind }: { kind: StepKindCode }) {
  return (
    <span data-block="StepKind" data-kind={kind} className="b-stepkind">
      {KIND_WORDS[kind]}
    </span>
  );
}

// Where one step of the chain stands, as a dot before its name (drawing s3): done (a tick on green), running (the action colour), waiting
// on a person (amber), or not yet (a quiet ring with the step's number). The words go to a screen reader.
export type StepDotState = "done" | "running" | "waiting" | "queued";
const DOT_WORDS: Record<StepDotState, string> = { done: "done", running: "running", waiting: "waiting on a person", queued: "not yet" };

export function StepDot({ state, n }: { state: StepDotState; n?: number }) {
  return (
    <span data-block="StepDot" data-dot={state} className="b-stepdot">
      <span aria-hidden="true">{state === "done" ? "✓" : n ?? ""}</span>
      <span className="sr-only">{DOT_WORDS[state]}</span>
    </span>
  );
}

// A code (an objective's, a statement's) in its kind's colour and the code face, so a code reads apart from the words beside it.
export function CodeTag({ kind, children }: { kind: "objective" | "assessment" | "skill"; children: React.ReactNode }) {
  return (
    <code data-block="CodeTag" data-kind={kind} className="b-codetag">
      {children}
    </code>
  );
}
