// How the reader is doing (goals/u3-marking.yaml), on the Assessments board's Reading view: the reader's record in every class, and the
// table of it by day, by kind of question or by how sure. The counts are the engine's; nothing here decides one.
import { Panel } from "@/components/parts";
import { questionKinds } from "@/lib/question-types";
import type { ReaderReport } from "@/lib/queries-read";
import { ReaderTable, type ReaderView } from "./reader-table";
import { dateWords as fmtDate } from "@/lib/week";

// It is the reader's record, in every class: its trust in a kind of question is earned across the school (`kind_trust`),
// so it is never narrowed to a person's classes, and it says so beside their own counts (goals/ux8a-numbers-true.yaml).
const n = (x: number) => x.toLocaleString("en-IN");
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "—");

export async function ReaderPanel({ r, view, page, keep, base }: { r: ReaderReport; view: ReaderView; page: number; keep: Record<string, string | undefined>; base?: string }) {
  const { words } = await questionKinds();
  const read = r.days.filter((d) => d.stood_behind > 0); // newest first
  const [latest, first] = [read[0], read[read.length - 1]];
  return (
    <Panel title="How the reader is doing" label="How the reader is doing" aside={`from ${n(r.checked)} answers checked, in every class`}>
      <p className="text-[length:var(--text-body)] leading-snug">
        In every class, people have checked {n(r.checked)} answers the reader read. It was right on <b>{pct(r.right, r.stood_behind)}</b> of the {n(r.stood_behind)} answers it gave, and left {n(r.gave_up)} for a person to read.
        {first && latest && first !== latest
          ? ` On the first papers it read (${fmtDate(first.day)}) it was right on ${pct(first.right, first.stood_behind)}; on the latest (${fmtDate(latest.day)}), ${pct(latest.right, latest.stood_behind)}.`
          : ""}
      </p>
      <details>
        <summary className="b-muted cursor-pointer">When it marks by itself</summary>
        <p className="b-muted">
          An answer in the boxes of a printed paper that is exactly the right number is marked right by the reader alone. Any other answer is marked by it only once its kind of question has agreed with you{" "}
          {Math.round(r.bar * 100)}% of the time over the last {r.window} checks. &ldquo;By kind of question&rdquo; says how many more each kind needs. Every check you make also teaches it how that child writes.
        </p>
      </details>
      {r.days.length || r.kinds.length || r.bands.length ? <ReaderTable r={r} words={words} view={view} page={page} keep={keep} base={base} /> : null}
    </Panel>
  );
}
