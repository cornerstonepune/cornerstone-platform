// A chain of steps and gates on one line (the Curriculum Studio, ADR 0211, drawing s1): each step a short bar, each gate a diamond, done
// green, waiting on a person amber, the rest quiet. Small enough for a table cell; the words are the strip's label (and each mark's, for a
// screen reader), never the colour alone.
export type ChainMark = { words: string; gate?: boolean; state: "done" | "waiting" | "queued" };
const LOOK = { done: "ok", waiting: "wait", queued: "quiet" } as const;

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
