import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import { StackBar } from "@/components/stack-bar";
import { StatTiles } from "@/components/stat-tile";
import { STATES, StatusChip } from "@/components/status-chip";
import { paperHref } from "@/lib/assessment-ui";
import { dateWords } from "@/lib/week";
import { Card } from "@/components/cards";
import { Details } from "@/components/details";
import { MARKS, tally, type ReportAnswer, type ReportCopy, type Verdict } from "@/lib/queries-assessment-report";

export const VERDICT_STATE = { "got-it": "partGot", "getting-there": "partGetting", "not-yet": "partNotYet" } as const satisfies Record<Verdict, "partGot" | "partGetting" | "partNotYet">;
const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** One sentence for a child's paper, from the rules: the parts still to work on, the commonest repeated mistake; every part got says so. */
export function childSummary(c: ReportCopy): string {
  const next = c.parts.filter((p) => p.verdict !== "got-it");
  if (!c.parts.length) return "";
  const top = c.errors.find((e) => e.pattern);
  if (!next.length) return `This child got it in every part of the paper: ${list(c.parts.map((p) => p.words))}.`;
  const [notYet, getting] = [next.filter((p) => p.verdict === "not-yet"), next.filter((p) => p.verdict === "getting-there")];
  const bits = [
    notYet.length ? `${list(notYet.map((p) => p.words))} ${notYet.length > 1 ? "need" : "needs"} to keep practising` : "",
    getting.length ? `${list(getting.map((p) => p.words))} ${getting.length > 1 ? "are" : "is"} getting there` : "",
  ].filter(Boolean);
  return `${bits.join("; ")}.${top ? ` The mistake that shows up again and again: ${top.name}.` : ""}`;
}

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
      {copy.thresholded ? copy.parts.length ? <Diagnosis copy={copy} /> : null : <p data-no-thresholds className="b-caption">The report&apos;s thresholds are not loaded yet.</p>}
      <StatTiles
        label="This child's paper"
        stats={[
          { id: "right", line: "right", n: t.right, value: ` of ${t.scored}`, tone: t.right > 0 ? "ok" : undefined },
          { id: "working", line: "wrong, working shown", n: t.working, tone: t.working > 0 ? "wait" : undefined },
          { id: "wrong", line: "wrong", n: t.wrong, tone: t.wrong > 0 ? "wait" : undefined },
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
          { key: "mark", label: "Mark", status: true, width: "14rem", value: (a) => a.mark, cell: (a) => <span data-mark={a.mark} data-tone={STATES[MARKS[a.mark]].tone}><StatusChip state={MARKS[a.mark]} /></span> },
          { key: "mistake", label: "Mistake", value: (a) => a.mistake },
        ]}
      />
    </div>
  );
}

/** The diagnosis above the evidence (ADR 0182): the parts of the paper, the conceptual errors, what this level asks and the objectives checked. */
function Diagnosis({ copy }: { copy: ReportCopy }) {
  return (
    <div className="grid gap-[var(--space-3)]">
      <p data-summary className="first-letter:uppercase">{childSummary(copy)}</p>
      <h2>Where the effort goes next</h2>
      <div className="grid gap-[var(--space-2)] md:grid-cols-2 xl:grid-cols-4">
        {copy.parts.map((p) => (
          <Card key={p.code} compact data-verdict={p.verdict} data-part={p.code}>
            <b>{p.words}</b>
            {p.objective ? <span data-part-objective className="b-caption">{p.objective}</span> : null}
            <StatusChip state={VERDICT_STATE[p.verdict]} />
            <span className="b-muted">{p.right} of {p.of}</span>
          </Card>
        ))}
      </div>
      {copy.errors.length || copy.noCause ? (
        <div data-errors className="grid gap-[var(--space-2)]">
          <h2>Mistakes to work on</h2>
          {copy.errors.map((e) => (
            <Card key={e.code} compact data-error={e.code} data-pattern={e.pattern ? "yes" : "no"}>
              <b>{e.name}</b>
              <span>{e.description}</span>
              <span className="b-muted">
                {e.pattern ? `Seen ${e.count} times on this paper.` : "Seen once: may be a slip."} Wrote: {e.wrote.map((w) => `Q${w.label} ${w.blank ? "left blank" : w.wrote}`).join(", ")}
              </span>
              {e.repair ? <span data-repair>{e.repair}</span> : null}
            </Card>
          ))}
          {copy.noCause ? <p className="b-caption">{copy.noCause} wrong {copy.noCause === 1 ? "answer has" : "answers have"} no cause named.</p> : null}
        </div>
      ) : null}
      {copy.looksLike ? <p data-level><b>What this level asks:</b> {copy.looksLike}</p> : null}
      {copy.objectives.length ? <div data-objectives><Details summary={copy.objectivesLinked ? `What the paper checks (${copy.objectives.length})` : `What the paper's skills may cover (${copy.objectives.length}), until its questions are linked`}>{copy.objectives.map((o) => <p key={o}>{o}</p>)}</Details></div> : null}
    </div>
  );
}
