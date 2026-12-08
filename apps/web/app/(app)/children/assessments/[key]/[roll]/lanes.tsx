import { Card } from "@/components/cards";
import { StackBar } from "@/components/stack-bar";
import type { State } from "@/components/status-chip";
import { qLabel } from "./question-label";
import { mistakeName } from "@/lib/mistake-name";
import type { CaptureAnswer } from "@/lib/queries-read";

// What this paper says, skill by skill, before anyone drills in: for each skill the questions touch, how many are right of those settled, how many are
// still with the person, the mistakes matched, and each answer one tap away. The three signals stay three (rule 5): a wrong answer with working is not a wrong answer.
// (The old Marking page's lanes, moved.)
export type Marked = { a: CaptureAnswer; at: number; mark: "right" | "wrong" | "working" | "blank" | "judge"; chip: { state: State; words: string }; leftOut?: boolean };
/** "5a–5d" for consecutive boxes of one question, else the labels as they are ("3, 7") */
const span = (labels: string[]) => {
  const [first, last] = [labels[0], labels[labels.length - 1]];
  const [n, a] = [first.match(/^\d+/)?.[0], first.slice(-1)];
  const run = labels.length > 1 && n && labels.every((l, i) => l === `${n}${String.fromCharCode(a.charCodeAt(0) + i)}`);
  return run ? `${first}–${last}` : labels.join(", ");
};

export function Lanes({ marks, lane, names }: { marks: Marked[]; lane: (a: CaptureAnswer) => string; names: Record<string, string> }) {
  const lanes = [...new Set(marks.map((x) => lane(x.a)))].map((name) => {
    const all = marks.filter((x) => lane(x.a) === name);
    // a question left out counts in no right, no settled, no open
    const rows = all.filter((x) => !x.leftOut);
    const out = all.filter((x) => x.leftOut).map((x) => qLabel(x.a, x.at));
    const settled = rows.filter((x) => x.mark !== "judge");
    return {
      name,
      rows,
      out: out.length ? ` · ${out.length} left out (${span(out)})` : "",
      right: settled.filter((x) => x.mark === "right").length,
      settled: settled.length,
      open: rows.length - settled.length,
      mistakes: [...new Set(settled.flatMap((x) => x.a.misconception_codes.map((c) => mistakeName(names, c, x.a.op, x.a.mistake_skills?.[c] ?? x.a.skill_code))))],
    };
  });
  if (!lanes.length) return null;
  // CP-62: a collapsed summary, one line of counts; the questions themselves are the strip above (no pill each)
  const line = lanes.map((l) => `${l.name}: ${l.settled ? `${l.right} of ${l.settled} right` : "none settled"}${l.open ? `, ${l.open} to judge` : ""}${l.out}`).join(" · ");
  return (
    <section aria-label="What this paper says, by skill" className="my-4">
    <Card as="details" open className="b-card" data-part="by-skill">
      <summary className="b-summary-line">
        <h3 className="b-card-h inline">What this paper says, by skill</h3> <span className="b-muted">{line}</span>
      </summary>
      <ol className="mt-2 grid gap-3">
        {lanes.map((l) => (
          <li key={l.name} data-lane={l.name}>
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h4>{l.name}</h4>
              <span className="b-muted">
                {l.settled ? `${l.right} of ${l.settled} right` : "nothing settled yet"}
                {l.open ? ` · ${l.open} still with you` : ""}
                {l.out}
              </span>
            </div>
            {l.settled ? <StackBar parts={[{ state: "done", n: l.right, words: "right" }, { state: "toCheck", n: l.settled - l.right, words: "not right" }]} /> : null}
            {l.mistakes.length ? <p className="mt-1 text-terracotta">Mistake matched: {l.mistakes.join("; ")}</p> : null}
          </li>
        ))}
      </ol>
    </Card>
    </section>
  );
}
