import { notFound } from "next/navigation";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { Card } from "@/components/cards";
import { HeatGrid } from "@/components/heat-grid";
import { PrintButton } from "@/components/print-button";
import { StackBar } from "@/components/stack-bar";
import { StatusChip } from "@/components/status-chip";
import { StatTiles } from "@/components/stat-tile";
import { requireStaff } from "@/lib/auth";
import { deadline } from "@/lib/deadline";
import { assessmentHref, paperHref } from "@/lib/assessment-ui";
import { loadReport, MARKS, tally, type ReportAnswer, type ReportCopy } from "@/lib/queries-assessment-report";
import { bars } from "./child-report";

const safeDecode = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

const rolls = (cs: readonly { roll: string }[]) => `Sr. No. ${cs.map((c) => c.roll).join(", ")}`;
const NO_SKILL = "Other questions";

/** The commonest named mistake among some answers, with its count; none when no mistake is named. */
const commonest = (xs: readonly ReportAnswer[]) => {
  const n = new Map<string, number>();
  for (const x of xs) if (x.mistake) n.set(x.mistake, (n.get(x.mistake) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
};

// The class report of one assessment (ADR 0181): signed-off papers only, question by question per paper version, children by Sr. No.
// (never by score), and by skill with who needs it again grouped by the mistake a person named.
export default async function ClassReportPage({ params }: { params: Promise<{ key: string }> }) {
  const me = await requireStaff();
  const key = safeDecode((await params).key);
  const report = await deadline(loadReport(key, me));
  if (!report) notFound();
  const waiting = report.copies.filter((c) => !c.settled);
  const done = report.copies.filter((c) => c.settled);
  const all = done.flatMap((c) => c.answers);
  const t = tally(all);
  // children at different levels hold different papers: one block per paper version, its level the heading
  const versions = [...new Set(done.map((c) => c.template))].map((tpl) => done.filter((c) => c.template === tpl));
  const skills = [...new Set(done.flatMap((c) => c.answers.map((a) => a.skill ?? NO_SKILL)))];
  const base = assessmentHref(key);
  return (
    <Screen
      stage="Class report"
      title={`Class report: ${report.title}`}
      purpose="Signed-off papers only: which questions the class missed, the mistake behind it, and who needs a skill again."
      next={{ href: base, label: "The assessment" }}
      action={<PrintButton label="Print class report" />}
    >
      <style>{"@page { size: A4 landscape; margin: 10mm; }"}</style>
      <p className="print:hidden"><Link href={`${base}/report/print`}>Print every child</Link> · <Link href={base}>Back to the assessment</Link></p>
      <div className="grid gap-[var(--space-3)]">
        <StatTiles
          label="The class report"
          stats={[
            { id: "settled", line: "papers signed off", n: done.length, value: ` of ${report.copies.length}`, tone: done.length > 0 ? "ok" : undefined },
            { id: "right", line: "answers right", n: t.right, value: ` of ${t.scored}`, tone: t.right > 0 ? "ok" : undefined },
            { id: "working", line: "wrong, working shown", n: t.working, tone: t.working > 0 ? "wait" : undefined },
            { id: "wrong", line: "wrong", n: t.wrong, tone: t.wrong > 0 ? "act" : undefined },
            { id: "blank", line: "blank", n: t.blank, tone: t.blank > 0 ? "quiet" : undefined },
          ]}
        />
        {waiting.length ? (
          <p data-report-waiting className="b-caption">
            {rolls(waiting)} not signed off yet: joins the report once signed off.{" "}
            {waiting.map((c) => (
              <Link key={c.roll} href={paperHref(key, c.roll)}>Check Sr. No. {c.roll}</Link>
            ))}
          </p>
        ) : null}
        {versions.map((cs) => {
          // the paper's questions, as the union of what its children answered, in paper order; a child who lacks one has an empty cell
          const qs = [...new Map(cs.flatMap((c) => c.answers).map((a) => [a.qid, a])).values()].sort((x, y) => x.at - y.at);
          return (
            <section key={cs[0].template} className="grid gap-[var(--space-3)]" aria-label={`${cs[0].level || "Paper"}, ${cs.length} children`}>
              <h2>{cs[0].level || "Paper"} · {cs.length} {cs.length === 1 ? "child" : "children"}</h2>
              <h3>Question by question</h3>
              <div className="grid gap-[var(--space-2)] md:grid-cols-2 xl:grid-cols-4">
                {qs.map((q) => {
                  const mine = cs.flatMap((c) => c.answers.filter((a) => a.qid === q.qid));
                  const m = tally(mine);
                  const top = commonest(mine);
                  return (
                    <Card key={q.id} compact data-question={q.label}>
                      <b>Q{q.label}</b> {q.asks}
                      <span className="b-muted">{q.skill ?? NO_SKILL}</span>
                      <StackBar parts={bars(mine)} />
                      <b data-q-right>{m.right} of {m.scored} right</b>
                      {top ? <span data-q-mistake>{top[0]} · {top[1]}</span> : null}
                    </Card>
                  );
                })}
              </div>
              <h3>Children × questions</h3>
              <div data-report-legend className="flex flex-wrap gap-[var(--space-2)]">
                {Object.values(MARKS).map((m) => <StatusChip key={m} state={m} compact />)}
              </div>
              <div data-report-grid className="overflow-x-auto">
                <HeatGrid
                  iconOnly
                  days={qs.map((q) => `Q${q.label}`)}
                  rows={cs.map((c) => {
                    const s = tally(c.answers);
                    const own = qs.map((q) => c.answers.find((a) => a.qid === q.qid));
                    return {
                      id: c.roll,
                      label: `Sr. No. ${c.roll}${c.name ? ` · ${c.name}` : ""}`,
                      href: `${base}/report/${encodeURIComponent(c.roll)}`,
                      cells: own.map((a) => (a ? MARKS[a.mark] : "notSeen")),
                      marks: own.map((a) => a?.mark ?? "none"),
                      score: `${s.right}/${s.scored}`,
                    };
                  })}
                />
              </div>
            </section>
          );
        })}
        {skills.length ? <h2>By skill</h2> : null}
        {skills.map((s) => (
          <SkillBlock key={s} name={s} done={done} />
        ))}
      </div>
    </Screen>
  );
}

/** One skill across every paper version: its bar, and the children who got it wrong or left it blank, grouped by the mistake named. */
function SkillBlock({ name, done }: { name: string; done: readonly ReportCopy[] }) {
  const own = (c: ReportCopy) => c.answers.filter((a) => (a.skill ?? NO_SKILL) === name);
  const t = tally(done.flatMap(own));
  const again = new Map<string, string[]>();
  for (const c of done)
    for (const a of own(c).filter((x) => x.mark === "working" || x.mark === "wrong" || x.mark === "blank")) {
      const why = a.mistake ?? (a.mark === "blank" ? "left blank" : "no mistake named");
      const who = again.get(why) ?? [];
      if (!who.includes(c.roll)) again.set(why, [...who, c.roll]);
    }
  return (
    <Card compact data-skill={name}>
      <b>{name}</b>
      <StackBar parts={bars(done.flatMap(own))} />
      <span>{t.right} of {t.scored} right</span>
      {[...again].map(([mistake, rs]) => (
        <p key={mistake} data-again className="m-0">{mistake}: Sr. No. {rs.join(", ")}</p>
      ))}
    </Card>
  );
}
