import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import { StackBar } from "@/components/stack-bar";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { paperHref } from "@/lib/assessment-ui";
import { dateWords } from "@/lib/week";
import { MARKS, tally, type ReportAnswer, type ReportCopy } from "@/lib/queries-assessment-report";

export const bars = (xs: readonly { mark: ReportAnswer["mark"] }[]) => {
  const t = tally(xs);
  return [
    { state: "markRight", n: t.right, words: "right" },
    { state: "markWorking", n: t.working, words: "wrong, working shown" },
    { state: "markWrong", n: t.wrong, words: "wrong" },
    { state: "markBlank", n: t.blank, words: "blank" },
  ].filter((p) => p.n > 0) as { state: "markRight" | "markWorking" | "markWrong" | "markBlank"; n: number; words: string }[];
};

/** One signed-off child's report, as the child's page and the print page both draw it; a copy not signed off says so and leads to its check. */
export function ChildReport({ keyOf, copy }: { keyOf: string; copy: ReportCopy }) {
  if (!copy.settled)
    return (
      <p data-not-settled>
        Not signed off yet. <Link href={paperHref(keyOf, copy.roll)}>Check this paper</Link>
      </p>
    );
  const t = tally(copy.answers);
  const skills = [...new Set(copy.answers.map((a) => a.skill ?? "Other questions"))];
  return (
    <div className="grid gap-[var(--space-3)]">
      <StatTiles
        label="This child's paper"
        stats={[
          { id: "right", line: "right", n: t.right, value: ` of ${t.scored}`, tone: t.right > 0 ? "ok" : undefined },
          { id: "working", line: "wrong, working shown", n: t.working, tone: t.working > 0 ? "wait" : undefined },
          { id: "wrong", line: "wrong", n: t.wrong, tone: t.wrong > 0 ? "act" : undefined },
          { id: "blank", line: "blank", n: t.blank, tone: t.blank > 0 ? "quiet" : undefined },
        ]}
      />
      <p className="b-caption">
        {copy.level ? `${copy.level} paper` : "Paper"}
        {copy.signedOn ? ` · signed off ${dateWords(copy.signedOn)}` : ""}
      </p>
      <h2>Skills</h2>
      <div className="grid gap-[var(--space-2)]">
        {skills.map((s) => {
          const mine = copy.answers.filter((a) => (a.skill ?? "Other questions") === s);
          return (
            <div key={s} data-skill-line>
              <b>{s}</b> <span className="b-muted">{tally(mine).right} of {tally(mine).scored} right</span>
              <StackBar parts={bars(mine)} />
            </div>
          );
        })}
      </div>
      <h2>Every question</h2>
      <DataTable
        label="Every question"
        rows={copy.answers}
        rowKey={(a) => a.id}
        more={{ page: 1, href: () => "#" }}
        limit={Math.max(copy.answers.length, 1)}
        wide
        extras={{ attrs: () => ({ "data-answer": "" }) }}
        columns={[
          { key: "q", label: "Q", width: "4rem", value: (a) => a.label },
          { key: "asks", label: "Asks", value: (a) => a.asks },
          { key: "right", label: "Right answer", width: "10rem", value: (a) => a.right },
          { key: "wrote", label: "Wrote", width: "10rem", value: (a) => a.wrote, keep: true },
          { key: "mark", label: "Mark", status: true, width: "14rem", value: (a) => a.mark, cell: (a) => <span data-mark={a.mark}><StatusChip state={MARKS[a.mark]} /></span> },
          { key: "mistake", label: "Mistake", value: (a) => a.mistake },
        ]}
      />
    </div>
  );
}
