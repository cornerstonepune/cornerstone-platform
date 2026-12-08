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
import { loadNote, runOf, WHY } from "@/lib/assessment-note";
import { Notice } from "@/components/parts";
import { EmptyState } from "@/components/empty-state";
import { Refresh } from "@/components/refresh";
import { Button } from "@/components/ui/button";
import { bars, VERDICT_STATE } from "./child-report";
import { approveAll, writeNotes } from "./note-actions";

const safeDecode = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

const rolls = (cs: readonly { roll: string }[]) => `Sr. No. ${cs.map((c) => c.roll).join(", ")}`;
/** "Sr. No. 1, 3", each number a link to that child's report. */
const Rolls = ({ base, rs }: { base: string; rs: readonly string[] }) => (
  <>
    Sr. No.{" "}
    {rs.map((r, i) => (
      <span key={r}>{i ? ", " : ""}<Link href={`${base}/report/${encodeURIComponent(r)}`}>{r}</Link></span>
    ))}
  </>
);
const NO_SKILL = "Other questions";
const GROUPS = [["ready", "got-it"], ["practice", "getting-there"], ["reteach", "not-yet"]] as const;

/** The parts of the paper across the signed-off copies, in paper order, each with the children in its three teaching groups (by Sr. No.). */
const teaching = (done: readonly ReportCopy[]) => {
  const codes = [...new Map(done.flatMap((c) => c.parts).map((p) => [p.code, p.words])).entries()];
  return codes.map(([code, words]) => ({ code, words, groups: GROUPS.map(([id, verdict]) => ({ id, verdict, who: done.filter((c) => c.parts.some((p) => p.code === code && p.verdict === verdict)) })) }));
};

/** One sentence for the class, from the rules: the part most children need another go at, or failing that more practice. */
const classSummary = (parts: ReturnType<typeof teaching>) => {
  for (const id of ["reteach", "practice"] as const) {
    const top = parts.map((p) => ({ p, n: p.groups.find((g) => g.id === id)!.who.length })).sort((a, b) => b.n - a.n)[0];
    if (top && top.n > 0) return `${top.p.words}: ${top.n} ${id === "reteach" ? `${top.n === 1 ? "child needs" : "children need"} to keep practising` : `${top.n === 1 ? "child is" : "children are"} getting there`}.`;
  }
  return parts.length ? "Every child got it in every part of this paper." : "";
};

/** Each named mistake across the class: who has it, commonest first. */
const classErrors = (done: readonly ReportCopy[]) => {
  const by = new Map<string, { code: string; name: string; description: string; repair: string; who: string[] }>();
  for (const c of done)
    for (const e of c.errors) {
      const had = by.get(e.code) ?? { code: e.code, name: e.name, description: e.description, repair: e.repair, who: [] };
      by.set(e.code, { ...had, who: [...had.who, c.roll] });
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
  const me = await requireStaff();
  const key = safeDecode((await params).key);
  const q = await searchParams;
  const report = await deadline(loadReport(key, me));
  if (!report) notFound();
  // the notes of the signed-off children: how many wait for approval, how many are still to write (or to write again)
  const notes = await deadline(
    Promise.all(report.copies.filter((c) => c.settled && c.childId).map(async (c) => ({ c, got: await loadNote(c.childId!, key) }))),
  );
  const run = await runOf(q.writing);
  const unapproved = notes.filter((n) => typeof n.got !== "string" && n.got.note && !n.got.note.approved_by && !n.got.note.out_of_date).length;
  const toWrite = notes.filter((n) => typeof n.got !== "string" && n.got.signedOff && (!n.got.note || n.got.note.out_of_date)).length;
  const approved = notes.filter((n) => typeof n.got !== "string" && n.got.note?.approved_by && !n.got.note.out_of_date).length;
  const ready = notes.some((n) => typeof n.got !== "string" && n.got.ready);
  const waiting = report.copies.filter((c) => !c.settled);
  const done = report.copies.filter((c) => c.settled);
  const all = done.flatMap((c) => c.answers);
  const t = tally(all);
  // children at different levels hold different papers: one block per paper version, its level the heading
  const versions = [...new Set(done.map((c) => c.template))].map((tpl) => done.filter((c) => c.template === tpl));
  const skills = [...new Set(done.flatMap((c) => c.answers.map((a) => a.skill ?? NO_SKILL)))];
  const base = assessmentHref(key);
  const parts = teaching(done);
  const errs = classErrors(done);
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
        {done.some((c) => !c.thresholded) ? <p data-no-thresholds className="b-caption">The report&apos;s thresholds are not loaded yet.</p> : parts.length ? <p data-summary>{classSummary(parts)}</p> : null}
        {parts.map((p) => (
          <Card key={p.code} compact data-qtype={p.code}>
            <b>{p.words}</b>
            {p.groups.filter((g) => g.who.length).map((g) => (
              <p key={g.id} data-group={g.id} className="m-0">
                <StatusChip state={VERDICT_STATE[g.verdict]} compact /> <Rolls base={base} rs={g.who.map((c) => c.roll)} />
              </p>
            ))}
          </Card>
        ))}
        {errs.length ? (
          <div data-class-errors className="grid gap-[var(--space-2)]">
            <h2>Mistakes to work on</h2>
            {errs.map((e) => (
              <Card key={e.code} compact data-error={e.code}>
                <b>{e.name}</b> <span className="b-muted">{e.who.length} {e.who.length === 1 ? "child" : "children"} · <Rolls base={base} rs={e.who} /></span>
                <span>{e.description}</span>
                {e.repair ? <span data-repair>{e.repair}</span> : null}
              </Card>
            ))}
          </div>
        ) : null}
        <StatTiles
          label="The class report"
          stats={[
            { id: "settled", line: "papers signed off", n: done.length, value: ` of ${report.copies.length}`, tone: done.length > 0 ? "ok" : undefined },
            { id: "right", line: "answers right", n: t.right, value: ` of ${t.scored}`, tone: t.right > 0 ? "ok" : undefined },
            { id: "working", line: "wrong, working shown", n: t.working, tone: t.working > 0 ? "wait" : undefined },
            { id: "wrong", line: "wrong", n: t.wrong, tone: t.wrong > 0 ? "wait" : undefined },
            { id: "blank", line: "blank", n: t.blank, tone: t.blank > 0 ? "quiet" : undefined },
          ]}
        />
        <section data-notes aria-label="Notes for the parents" className="grid gap-[var(--space-2)]">
          <h2>Notes for the parents</h2>
          <p className="b-muted">One note a child, written from their own answers on this paper. Read one from its row below, or approve the ones that are ready.</p>
          {run?.status === "running" ? (
            <Notice tone="neem">
              <Refresh />
              Notes are being written and checked against each child&apos;s answers. This page updates itself.
            </Notice>
          ) : null}
          {run?.status === "error" ? <Notice tone="bamboo">The notes were not all kept: {run.error}. Nothing approved was changed.</Notice> : null}
          {q.error ? <Notice tone="bamboo">{WHY[q.error] ?? `The engine said no (${q.error}).`}</Notice> : null}
          {q.approved !== undefined ? (
            <p data-approve-all-done>
              <b>{Number(q.approved) || 0} {Number(q.approved) === 1 ? "note" : "notes"} approved</b>
              {toWrite ? `, ${toWrite} still to write again` : ""}.
            </p>
          ) : null}
          {notes.length === 0 ? (
            <EmptyState>No paper is signed off yet, so there is nothing to write notes from.</EmptyState>
          ) : (
            <div className="flex flex-wrap items-center gap-[var(--space-2)]">
              {unapproved > 0 ? (
                <form action={approveAll}>
                  <input type="hidden" name="key" value={key} />
                  <Button type="submit" icon="confirm" data-approve-all>Approve all notes ({unapproved})</Button>
                </form>
              ) : null}
              {toWrite > 0 && ready ? (
                <form action={writeNotes}>
                  <input type="hidden" name="key" value={key} />
                  <Button type="submit" variant="outline" icon="send" data-write-notes>Write the missing notes ({toWrite})</Button>
                </form>
              ) : null}
              <span className="b-caption">
                {approved} approved · {unapproved} waiting for approval · {toWrite} to write
              </span>
            </div>
          )}
          {notes.length > 0 && !ready && toWrite > 0 ? (
            <p className="b-caption">The note&apos;s writer has not passed its check yet, so no note can be written until it does.</p>
          ) : null}
        </section>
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
