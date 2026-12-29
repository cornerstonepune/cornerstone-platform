import { Share } from "@/components/paper-way";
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
import { assessmentHref } from "@/lib/assessment-ui";
import { loadReport, MARKS, tally, type ReportAnswer, type ReportCopy } from "@/lib/queries-assessment-report";
import { classNotes, runOf, WHY } from "@/lib/assessment-note";
import { Notice } from "@/components/parts";
import { EmptyState } from "@/components/empty-state";
import { Refresh } from "@/components/refresh";
import { Button } from "@/components/ui/button";
import { bars, toCheck, VERDICT_STATE } from "./child-report";
import { DataTable } from "@/components/data-table";
import "./report.css";
import { writeNotes } from "./note-actions";
import { needRight } from "@/lib/rights";

const safeDecode = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

const rolls = (cs: readonly ReportCopy[]) => `Sr. No. ${cs.map((c) => c.said).join(", ")}`;
/** "Sr. No. 1, 3", each number a link to that child's report. */
const Rolls = ({ cs }: { cs: readonly ReportCopy[] }) => (
  <>
    Sr. No.{" "}
    {cs.map((c, i) => (
      <span key={c.id}>{i ? ", " : ""}<Link href={c.report}>{c.said}{c.name ? ` ${c.name.split(" ")[0]}` : ""}</Link></span>
    ))}
  </>
);
const NO_SKILL = "Other questions";
const BLANK_SHARE = 0.4;
/** The least "got it" verdict a child has on this paper, or none when no part was read. */
const worst = (c: ReportCopy) => (c.parts.some((p) => p.verdict === "not-yet") ? "not-yet" : c.parts.some((p) => p.verdict === "getting-there") ? "getting-there" : c.parts.length ? "got-it" : null);
const lower = (x: string) => x.charAt(0).toLowerCase() + x.slice(1);

/** One sentence for the class: the kind of question (else the part) where the class drops most, against the one it does best. */
const classSummary = (read: readonly ReportCopy[]) => {
  const sum = new Map<string, { words: string; right: number; of: number }>();
  for (const c of read)
    for (const p of c.parts)
      for (const k of p.kinds.length ? p.kinds : [{ code: p.code, words: p.words, right: p.right, of: p.of }]) {
        const x = sum.get(k.code) ?? { words: k.words, right: 0, of: 0 };
        sum.set(k.code, { ...x, right: x.right + k.right, of: x.of + k.of });
      }
  const xs = [...sum.values()].filter((x) => x.of > 0).map((x) => ({ ...x, share: x.right / x.of })).sort((a, b) => a.share - b.share);
  if (!xs.length) return "";
  const pct = (x: { share: number }) => `${Math.round(100 * x.share)}%`;
  if (xs.length === 1) return `${pct(xs[0])} of answers right on "${lower(xs[0].words)}".`;
  const [low, high] = [xs[0], xs[xs.length - 1]];
  return `The class does best on "${lower(high.words)}" (${pct(high)} right) and drops most on "${lower(low.words)}" (${pct(low)} right).`;
};

/** The small groups to teach next: each part or kind a child got under the not-yet share of, and each mistake two or more children made. */
const teachGroups = (read: readonly ReportCopy[], errs: ReturnType<typeof classErrors>) => {
  const out: { key: string; title: string; why: string; who: ReportCopy[] }[] = [];
  const parts = [...new Map(read.flatMap((c) => c.parts).map((p) => [p.code, p])).values()];
  for (const p of parts) {
    const kinds = [...new Map(read.flatMap((c) => c.parts.filter((x) => x.code === p.code).flatMap((x) => x.kinds)).map((k) => [k.code, k])).values()];
    if (kinds.length)
      for (const k of kinds) {
        const who = read.filter((c) => c.parts.some((x) => x.code === p.code && x.kinds.some((y) => y.code === k.code && y.right / y.of < 0.5)));
        if (who.length) out.push({ key: `kind:${k.code}`, title: k.words, why: "Got fewer than half of these right on this paper.", who });
      }
    else {
      const who = read.filter((c) => c.parts.some((x) => x.code === p.code && x.verdict === "not-yet"));
      if (who.length) out.push({ key: `part:${p.code}`, title: p.words.replace(/\.$/, ""), why: "Got fewer than half of these right on this paper.", who });
    }
  }
  for (const e of errs.filter((x) => x.who.length > 1)) out.push({ key: `mistake:${e.code}`, title: e.name, why: e.repair ? `Try: ${e.repair}` : "The same mistake on more than one paper.", who: e.who });
  return out;
};

/** Each named mistake across the class: who has it, commonest first. */
const classErrors = (done: readonly ReportCopy[]) => {
  const by = new Map<string, { code: string; name: string; description: string; repair: string; who: ReportCopy[] }>();
  for (const c of done)
    for (const e of c.errors) {
      const had = by.get(e.code) ?? { code: e.code, name: e.name, description: e.description, repair: e.repair, who: [] };
      by.set(e.code, { ...had, who: [...had.who, c] });
    }
  return [...by.values()].sort((a, b) => b.who.length - a.who.length || a.name.localeCompare(b.name));
};

/** The commonest named mistake among some answers, with its count; none when no mistake is named. */
const commonest = (xs: readonly ReportAnswer[]) => {
  const n = new Map<string, number>();
  for (const x of xs) if (x.mistake) n.set(x.mistake, (n.get(x.mistake) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
};

// The class report of one assessment (ADR 0181): signed-off papers only, question by question per paper version, children by Sr. No.
// (never by score), and by skill with who needs it again grouped by the mistake a person named.
export default async function ClassReportPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await needRight("assessments");
  const me = await requireStaff();
  const key = safeDecode((await params).key);
  const q = await searchParams;
  const report = await deadline(loadReport(key, me));
  if (!report) notFound();
  // the notes of the signed-off children, read from the database in one query: the engine is only asked to act
  const signed = report.copies.filter((c) => c.settled && c.childId).map((c) => c.childId!);
  const { approved, waiting: unapproved, stale, toWrite, ready } = await deadline(classNotes(key, signed));
  const run = await runOf(q.writing);
  const waiting = report.copies.filter((c) => !c.settled);
  const done = report.copies.filter((c) => c.settled);
  const all = done.flatMap((c) => c.answers);
  const t = tally(all);
  // children at different levels hold different papers: one block per paper version, its level the heading
  // (children who each hold a paper of their own share one block a level: a question only one child was asked is on that child's report)
  const papers = [...new Set(done.map((c) => c.template))].map((tpl) => done.filter((c) => c.template === tpl));
  const own = papers.filter((cs) => cs.length === 1).flat();
  const versions = [
    ...papers.filter((cs) => cs.length > 1).map((cs) => ({ cs, same: true })),
    ...[...new Set(own.map((c) => c.level))].map((level) => ({ cs: own.filter((c) => c.level === level), same: false })),
  ];
  const base = assessmentHref(key);
  const errs = classErrors(done);
  // a mostly blank paper is checked before it is read (ADR 0203 item 3): it counts in no verdict, group or summary
  const checks = done.filter(toCheck);
  const read = done.filter((c) => !toCheck(c));
  const gotAll = read.filter((c) => c.parts.length && c.parts.every((p) => p.verdict === "got-it"));
  const kindCols = [...new Map(read.flatMap((c) => c.parts.flatMap((p) => p.kinds)).map((k) => [k.code, k])).values()];
  const groups = teachGroups(read, errs);
  const wrongs = read.flatMap((c) => c.answers).filter((a) => a.mark === "wrong" || a.mark === "working").length;
  const unexplained = read.flatMap((c) => c.answers).filter((a) => (a.mark === "wrong" || a.mark === "working") && !a.code && !a.none).length;
  return (
    <Screen
      stage=""
      title="Class report"
      purpose="Signed-off papers only: which questions the class missed, the mistake behind it, and who needs a skill again."
      next={null}
      action={<PrintButton label="Print class report" />}
    >
      <style>{"@page { size: A4 landscape; margin: 10mm; }"}</style>
      <p className="flex flex-wrap gap-x-[var(--space-4)]"><Link href={base}>{report.title}</Link><Link className="print:hidden" href={`${base}/report/print`}>Print every child</Link></p>
      <div className="grid gap-[var(--space-3)]">
        <StatTiles
          label="The class report"
          stats={[
            { id: "settled", line: "papers signed off", n: done.length, value: ` of ${report.copies.length}`, tone: done.length > 0 ? "ok" : undefined },
            { id: "got", line: "got it on this paper", n: gotAll.length, value: ` of ${read.length}`, tone: gotAll.length > 0 ? "ok" : undefined },
            { id: "right", line: "answers right", n: t.right, value: ` of ${t.scored}`, tone: t.right > 0 ? "ok" : undefined },
            { id: "working", line: "wrong, working shown", n: t.working, tone: t.working > 0 ? "wait" : undefined },
            { id: "blank", line: "left blank", n: t.blank, tone: t.blank > 0 ? "quiet" : undefined },
            { id: "check", line: "papers to check first", n: checks.length, tone: checks.length > 0 ? "wait" : undefined },
          ]}
        />
        {done.some((c) => !c.thresholded) ? <p data-no-thresholds className="b-caption">The report&apos;s thresholds are not loaded yet.</p> : read.length ? <p data-summary className="ar-lead">{classSummary(read)}</p> : null}
        {read.length ? (
          <div className="ar-row">
            <Card as="section" tone="quiet" className="ar-box" data-box="next" data-skill="" aria-label="Teach next">
              <h3>Teach next · small groups</h3>
              {groups.length ? groups.map((g) => (
                <div key={g.key} className="ar-obj" data-teach={g.key} {...(g.key.startsWith("mistake:") ? { "data-again": "" } : {})}>
                  <div className="ar-mh"><b>{g.title}</b> <span className="b-muted">{g.who.length} {g.who.length === 1 ? "child" : "children"}</span></div>
                  <span className="b-muted">{g.why}</span>
                  <span><Rolls cs={g.who} /></span>
                </div>
              )) : <p className="b-muted">Every child got it on this paper: nothing to teach again from it.</p>}
            </Card>
            {checks.length || unexplained ? <Card as="section" tone="quiet" className="ar-box" data-box="checks" aria-label="Check first">
              <h3>Check these papers before reading them</h3>
              {checks.length ? (
                <div className="ar-obj" data-check-papers>
                  <b>{checks.map((c) => `Sr. No. ${c.said}`).join(", ")}: mostly blank</b>
                  <span className="b-muted">More than {Math.round(BLANK_SHARE * 100)}% of the answers are blank. That may be a scan or reading gap, not the child: open the paper and confirm. These papers get no verdict until then.</span>
                </div>
              ) : null}
              {unexplained ? (
                <div className="ar-obj" data-unexplained={unexplained}>
                  <b>Wrong answers no pattern explains yet: {unexplained} of {wrongs}</b>
                  <span className="b-muted">They match no known mistake when worked back. An educator can look at the working on the child&apos;s page.</span>
                </div>
              ) : null}
            </Card> : null}
          </div>
        ) : null}
        {read.length ? (
          <Card as="section" tone="quiet" className="ar-box" aria-label="Every child">
            <h3>Every child{kindCols.length ? ", by kind of question" : ""}</h3>
            <DataTable
              label="Every child"
              rows={read}
              rowKey={(c) => c.id}
              more={{ page: 1, href: () => "#" }}
              limit={Math.max(read.length, 1)}
              extras={{ attrs: (c) => ({ "data-child-row": c.roll }) }}
              columns={[
                { key: "child", label: "Child", value: (c) => `Sr. No. ${c.roll}${c.name ? ` · ${c.name}` : ""}`, cell: (c) => <Link href={c.report}>Sr. No. {c.roll}{c.name ? ` · ${c.name}` : ""}</Link> },
                ...kindCols.map((k) => ({ key: `k-${k.code}`, label: k.words, num: true, width: "9rem", value: (c: ReportCopy) => { const x = c.parts.flatMap((p) => p.kinds).find((y) => y.code === k.code); return x ? `${x.right} of ${x.of}` : null; } })),
                { key: "right", label: "Right", num: true, width: "7rem", value: (c) => `${tally(c.answers).right} of ${tally(c.answers).scored}`, cell: (c) => <Share n={tally(c.answers).right} of={tally(c.answers).scored} /> },
                { key: "verdict", label: "On this paper", status: true, width: "12rem", value: (c) => worst(c) ?? "", cell: (c) => { const v = worst(c); return v ? <StatusChip state={VERDICT_STATE[v]} words={v === "got-it" ? "Got it" : undefined} compact /> : null; } },
                { key: "mistake", label: "Main mistake", value: (c) => c.errors[0] ? `${c.errors[0].name} (${c.errors[0].count})` : null },
              ]}
            />
          </Card>
        ) : null}
        <section data-notes aria-label="Notes for the parents" className="grid gap-[var(--space-2)]">
          <h2>Notes for the parents</h2>
          <p className="b-muted">One note a child, written from their own answers on this paper. Each note reaches a parent only once an educator has opened it, read it and signed it: open a child from their row below.</p>
          {run?.status === "running" ? (
            <Notice tone="neem">
              <Refresh />
              Notes are being written and checked against each child&apos;s answers. This page updates itself.
            </Notice>
          ) : null}
          {run?.status === "error" ? <Notice tone="bamboo">The notes were not all kept: {run.error}. Nothing approved was changed.</Notice> : null}
          {q.error ? <Notice tone="bamboo">{WHY[q.error] ?? `The engine said no (${q.error}).`}</Notice> : null}
          {signed.length === 0 ? (
            <EmptyState>No paper is signed off yet, so there is nothing to write notes from.</EmptyState>
          ) : (
            <div className="flex flex-wrap items-center gap-[var(--space-2)]">
              {toWrite + stale > 0 && ready ? (
                <form action={writeNotes}>
                  <input type="hidden" name="key" value={key} />
                  <Button type="submit" variant="outline" icon="send" data-write-notes>Write the missing notes ({toWrite + stale})</Button>
                </form>
              ) : null}
              <span className="b-caption">
                {approved} signed · {unapproved} to read and sign{stale ? ` · ${stale} out of date: write again` : ""} · {toWrite} still to write
              </span>
            </div>
          )}
          {signed.length > 0 && !ready && toWrite + stale > 0 ? (
            <p className="b-caption">The note&apos;s writer has not passed its check yet, so no note can be written until it does.</p>
          ) : null}
        </section>
        {waiting.length ? (
          <p data-report-waiting className="b-caption">
            {rolls(waiting)} not signed off yet: joins the report once signed off.{" "}
            {waiting.map((c, i) => (
              <span key={c.paper}>{i ? " · " : ""}<Link href={c.paper}>Check Sr. No. {c.said}</Link></span>
            ))}
          </p>
        ) : null}
        {versions.map(({ cs, same }) => {
          // the paper's questions, as the union of what its children answered, in paper order; a child who lacks one has an empty cell
          const of = (a: ReportAnswer) => (same ? a.qid : a.label);
          const qs = [...new Map(cs.flatMap((c) => c.answers).map((a) => [of(a), a])).values()].sort((x, y) => x.at - y.at);
          return (
            <section key={cs[0].template} className="grid gap-[var(--space-3)]" aria-label={`${cs[0].level || "Paper"}, ${cs.length} children`}>
              <h2>{cs[0].level || "Paper"} · {cs.length} {cs.length === 1 ? "child" : "children"}</h2>
              {same ? <>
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
              </> : cs.length > 1 ? <p className="b-muted">Each child has their own questions: open a child for what was asked.</p> : null}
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
                    const own = qs.map((q) => c.answers.find((a) => of(a) === of(q)));
                    return {
                      id: c.roll,
                      label: `Sr. No. ${c.roll}${c.name ? ` · ${c.name}` : ""}`,
                      href: c.report,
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
      </div>
    </Screen>
  );
}
