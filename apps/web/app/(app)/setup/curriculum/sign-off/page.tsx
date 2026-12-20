import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { ActionButton } from "@/components/ui/action";
import { Tip } from "@/components/tip";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { TaughtAs } from "@/components/taught-as";
import { StatTiles } from "@/components/stat-tile";
import { requireStaff } from "@/lib/auth";
import { signoff, type Kind, type Link as L, type Signoff } from "@/lib/curriculum-signoff";
import { grades as schoolGrades } from "@/lib/queries";
import { subjectList } from "@/lib/curriculum-tree";
import { needRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { answer, signGrade } from "./actions";
import { Peek } from "./peek";
import { QueueNav } from "../queue-nav";

// The maths signer's page (#1360, ADR 0195 A5): the machine matched the grade's objectives to the Cambridge statements and tagged each kind
// of question to an objective. The signer looks only at what needs a look, and signs the rest together at the bottom. Reads are
// lib/curriculum-signoff.ts; every write is the engine's (`/curriculum/sign-off`), which refuses anyone but the named signer.
const TABS = [["needs", "Needs you"], ["fine", "Looks fine"], ["nocode", "Objectives with no code"]] as const;
const short = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s || "Words not loaded");
const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }).replace("Sept", "Sep");

function Seg({ label, items }: { label: string; items: { href: string; label: string; on: boolean; count?: number }[] }) {
  return (
    <div data-segments role="group" aria-label={label} className="b-seg">
      {items.map((i) => (
        <Link key={i.label} href={i.href} aria-current={i.on ? "true" : undefined}>
          {i.label}
          {i.count != null ? <b>{i.count.toLocaleString("en-IN")}</b> : null}
        </Link>
      ))}
    </div>
  );
}

/** One button of a row's answer: the form carries what the answer is about. */
function Ask({ grade, tab, action, words, fields }: { grade: string; tab: string; action: string; words: string; fields: Record<string, string> }) {
  return (
    <form action={answer} className="inline">
      <input type="hidden" name="grade" value={grade} />
      <input type="hidden" name="tab" value={tab} />
      <input type="hidden" name="action" value={action} />
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button className="btn secondary" data-answer={`${action}:${fields.lo}${fields.statement ? `:${fields.statement}` : ""}`}>{words}</button>
    </form>
  );
}

const link = (l: L) => ({ lo: l.lo, framework: l.framework, statement: l.statement });

export default async function SignOffPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await needRight("curriculum");
  const me = await requireStaff();
  const q = await searchParams;
  const [s, names, subjects] = await Promise.all([signoff(q.grade), schoolGrades(), subjectList()]);
  if (!s) {
    return (
      <Screen stage="" title="Does the curriculum cover Cambridge?" purpose="Sign the Cambridge links and question tags of a grade." next={{ href: "/setup/curriculum", label: "Curriculum" }}>
        <EmptyState next={{ href: "/setup/curriculum", label: "Open the curriculum" }}>The school has not named the subject and grades to sign yet.</EmptyState>
      </Screen>
    );
  }
  const gradeName = (g: string) => names.name(g);
  const tab = TABS.some(([t]) => t === q.tab) ? q.tab! : "needs";
  const mine = !!s.signer && s.signer === me.id;
  const need = s.odd.length + s.unheld.length + s.sentBack.length;
  const toSign = s.odd.length + s.fine.length;
  const here = (t: string) => `/setup/curriculum/sign-off?${new URLSearchParams({ grade: s.grade, tab: t })}`;

  const words = (l: { printed: string; level: string; words: string }) => (
    <Peek title={`${l.printed} · ${l.level}`}>
      <p>{l.words || "The words of this statement are not loaded."}</p>
    </Peek>
  );
  const base: Column<L>[] = [
    { key: "code", label: "Code", width: "6rem", value: (l) => l.printed },
    { key: "level", label: "Stage", width: "6rem", value: (l) => l.level },
    { key: "words", label: "Cambridge says", value: (l) => short(l.words) },
    { key: "lo", label: "Objective", width: "9rem", value: (l) => l.lo },
    { key: "title", label: "Our words", value: (l) => l.title, cell: (l) => <TaughtAs title={l.title} taught={l.taught_as} /> },
    { key: "relation", label: "How it covers", width: "8rem", value: (l) => l.relation.replace("_", " "), tone: (l) => (l.relation === "extends" ? "wait" : l.relation === "meets" ? "ok" : null) },
    { key: "peek", label: "Words", width: "8rem", value: () => "Details", cell: words },
  ];
  const oddColumns: Column<{ link: L; why: string }>[] = [
    ...base.map((c) => ({ ...c, value: (r: { link: L }) => c.value(r.link), cell: c.cell && ((r: { link: L }) => c.cell!(r.link)), tone: c.tone && ((r: { link: L }) => c.tone!(r.link)) })),
    { key: "why", label: "Why flagged", value: (r) => r.why },
    ...(mine
      ? [{ key: "call", label: "Your call", width: "13rem", value: () => "Fine", cell: (r: { link: L }) => (
          <span className="inline-flex gap-2">
            <Ask grade={s.grade} tab="needs" action="fine" words="Fine" fields={link(r.link)} />
            <Ask grade={s.grade} tab="needs" action="wrong" words="Wrong link" fields={link(r.link)} />
          </span>
        ) }]
      : []),
  ];
  const fineColumns: Column<L>[] = [
    ...base,
    ...(mine ? [{ key: "call", label: "Your call", width: "8rem", value: () => "Not quite", cell: (l: L) => <Ask grade={s.grade} tab="fine" action="wrong" words="Not quite" fields={link(l)} /> }] : []),
  ];
  const kindColumns = (withPick: boolean): Column<Kind>[] => [
    { key: "kind", label: "Kind of question", width: "12rem", value: (k) => k.key },
    { key: "ex", label: "Example questions", value: (k) => k.examples.join(" · ") || "No active question yet" },
    { key: "lo", label: "Objective", width: "9rem", value: (k) => k.lo },
    { key: "title", label: "Our words", value: (k) => k.title, cell: (k) => <TaughtAs title={k.title} taught={k.taught} /> },
    { key: "why", label: withPick ? "Why it is here" : "Why it was chosen", value: (k) => k.reason },
    ...(withPick && mine
      ? [{ key: "call", label: "Your pick", width: "17rem", value: () => "Use", cell: (k: Kind) => (
          <form action={answer} className="inline-flex gap-2">
            <input type="hidden" name="grade" value={s.grade} />
            <input type="hidden" name="tab" value="needs" />
            <input type="hidden" name="action" value="pick" />
            <input type="hidden" name="kind" value={k.key} />
            <select name="lo" defaultValue={k.lo} aria-label={`Objective for ${k.key}`} data-pick={k.key}>
              {k.options.map((o) => (
                <option key={o.code} value={o.code}>{o.code} {o.title}</option>
              ))}
            </select>
            <button className="btn secondary" data-answer={`pick:${k.key}`}>Use this</button>
          </form>
        ) }]
      : []),
  ];
  const section = (title: string, line: string, body: React.ReactNode, n: number) => (
    <section aria-label={title} className="grid gap-[var(--space-2)]">
      <h2 className="text-[length:var(--text-lead)]">{title} ({n})</h2>
      <p className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">{line}</p>
      {body}
    </section>
  );
  // a long list is read a strand at a time (Number, Geometry and measure, Statistics and probability, then the code's family: 1Nc.01 is Number · Nc)
  // `unit` groups by the objective's unit instead (objectives with no code have no strand); past 12 rows only the first group opens,
  // so a long list is read one group at a time (17 Dec audit: the no-code tab was 58 rows, 4 screens)
  const table = <T,>(label: string, columns: Column<T>[], rows: T[], rowKey: (r: T) => string, attrs?: (r: T) => Record<string, string>, code?: (r: T) => string, unit?: (r: T) => string) => {
    const by = unit ?? (code ? (r: T) => strandOf(code(r)) : null);
    const groups = by && rows.length > 12 ? [...Map.groupBy(rows, by)] : null;
    return (
      <DataTable
        label={label}
        columns={columns}
        rows={rows}
        rowKey={rowKey}
        wide
        limit={rows.length}
        more={{ page: 1, href: () => "#" }}
        extras={{ attrs }}
        folds={groups?.map(([name, rs], i) => ({ key: name, open: !unit || i === 0, rows: rs, head: <h3 className="text-[length:var(--text-title-small)] font-semibold">{name} <span className="text-[var(--ink-muted)]">{rs.length}</span></h3> }))}
      />
    );
  };

  const needs = (
    <div className="grid gap-[var(--space-5)]">
      {need === 0 ? (
        <EmptyState action={<Link className="btn" href={here("fine")}>Look at what looks fine</Link>}>Nothing needs you for {gradeName(s.grade)}.</EmptyState>
      ) : null}
      {s.odd.length ? section("Odd links", "The machine flags a link when an objective extends a later stage, or one narrow objective stands for a broad code.",
        table("Odd links", oddColumns, s.odd, (r) => `${r.link.statement}~${r.link.lo}`, (r) => ({ "data-odd": `${r.link.statement}~${r.link.lo}` })), s.odd.length) : null}
      {s.unheld.length ? section(`No ${gradeName(s.grade)} objective`, "A Cambridge code of this grade that none of our objectives holds. Say where it is taught.",
        table("Codes with no objective", [
          { key: "code", label: "Code", width: "6rem", value: (u: Signoff["unheld"][number]) => u.printed },
          { key: "level", label: "Stage", width: "6rem", value: (u) => u.level },
          { key: "words", label: "Cambridge says", value: (u) => short(u.words) },
          { key: "peek", label: "Words", width: "8rem", value: () => "Details", cell: words },
        ], s.unheld, (u) => u.statement, undefined, (u) => u.printed), s.unheld.length) : null}
      {s.sentBack.length ? section("Question kinds sent back", "The checker did not agree with the machine's pick. Choose the objective, or leave the kind as it is.",
        table("Question kinds sent back", kindColumns(true), s.sentBack, (k) => k.key, (k) => ({ "data-sent-back": k.key })), s.sentBack.length) : null}
    </div>
  );
  const fine = s.fine.length || s.checked.length ? (
    <div className="grid gap-[var(--space-5)]">
      {s.fine.length ? section("Cambridge links that look fine", "Several small objectives together cover one code, so most say partly. Mark a row \"Not quite\" only if it looks off.",
        table("Links that look fine", fineColumns, s.fine, (l) => `${l.statement}~${l.lo}`, (l) => ({ "data-fine": `${l.statement}~${l.lo}` }), (l) => l.printed ?? ""), s.fine.length) : null}
      {s.checked.length ? section("Question kinds that look fine", "Each kind of question is tagged to one objective, read and agreed by the checker.",
        table("Question kinds that look fine", kindColumns(false), s.checked, (k) => k.key, (k) => ({ "data-checked": k.key })), s.checked.length) : null}
    </div>
  ) : (
    <EmptyState action={<Link className="btn" href={here("needs")}>Back to what needs you</Link>}>Nothing is waiting to be signed for {gradeName(s.grade)}.</EmptyState>
  );
  const nocode = s.noCode.length ? section("Objectives with no code", "Our objectives that hold no Cambridge code. \"School's own\" says so for good; leave it if it should get one.",
    table("Objectives with no code", [
      { key: "lo", label: "Objective", width: "9rem", value: (o: { code: string; title: string }) => o.code },
      { key: "title", label: "Our words", value: (o) => o.title },
      ...(mine ? [{ key: "call", label: "Your call", width: "9rem", value: () => "School's own", cell: (o: { code: string }) => <Ask grade={s.grade} tab="nocode" action="school_own" words="School's own" fields={{ lo: o.code }} /> }] : []),
    ], s.noCode, (o) => o.code, (o) => ({ "data-no-code": o.code }), undefined, (o) => o.unit ?? "No unit yet"), s.noCode.length)
  : <EmptyState action={<Link className="btn" href={here("fine")}>Look at what looks fine</Link>}>Every {gradeName(s.grade)} objective holds a Cambridge code or says it is the school&apos;s own.</EmptyState>;

  const signed = s.signedAt && s.signedBy;
  return (
    <Screen
      stage=""
      title={`Does ${gradeName(s.grade)} ${subjects.find((x) => x.code === s.subject)?.name ?? s.subject} cover Cambridge?`}
      purpose="The machine matched each Cambridge code to our objectives. Settle what needs you, then sign the grade."
      next={{ href: "/setup/curriculum", label: "Curriculum" }}
    >
      <QueueNav at="signoff" />
      {q.error ? <p role="alert" className="tt-error">{q.error}</p> : null}
      {q.said ? <p role="status" className="tt-note" data-said>{q.said}</p> : null}
      <Seg label="Grade" items={s.grades.map((g) => ({ href: `/setup/curriculum/sign-off?${new URLSearchParams({ grade: g, tab })}`, label: gradeName(g), on: g === s.grade }))} />
      <StatTiles
        label="The grade at a glance"
        stats={[
          { id: "codes", n: s.statements, line: "Cambridge codes" },
          { id: "linked", n: s.held, line: "Linked" },
          { id: "need", n: need, line: "Need you", tone: need ? "act" : "ok" },
          { id: "nocode", n: s.noCode.length, line: "Objectives with no code", tone: s.noCode.length ? "wait" : "ok" },
          { id: "tagged", n: s.checked.length + s.live, line: "Questions tagged" },
          { id: "signed", n: s.signedLinks, line: "Links signed", tone: s.signedLinks ? "ok" : "quiet", change: s.live ? `${s.live} question tags` : undefined },
        ]}
      />
      <Seg label="Part of the list" items={TABS.map(([t, label]) => ({ href: here(t), label, on: t === tab, count: t === "needs" ? need : t === "fine" ? s.fine.length + s.checked.length : s.noCode.length }))} />
      {tab === "needs" ? needs : tab === "fine" ? fine : nocode}
      <div data-sign-bar className="sticky bottom-0 z-10 mt-[var(--space-5)] flex flex-wrap items-center justify-between gap-[var(--space-3)] border-t border-[var(--line)] bg-[var(--panel)] p-[var(--space-3)]">
        <p data-signed={signed ? "" : undefined} className="inline-flex flex-wrap items-center gap-[var(--space-1)]">
          <Tip term="Sign">Signing a grade records, in your name and with the date, that its Cambridge links and question tags are right. Questions use the tags only after that.</Tip>
          {signed
            ? `Signed by ${s.signedBy} on ${day(s.signedAt!)}: ${s.signedLinks} Cambridge links and ${s.live} question tags.`
            : mine ? `${need} still need you. Signing now accepts them and every other link and tag.` : "Only the person the school named as the maths signer can sign."}
        </p>
        {mine && toSign + s.checked.length ? (
          <form action={signGrade}>
            <input type="hidden" name="grade" value={s.grade} />
            <ActionButton kind="sign" primary data-sign>
              Sign {gradeName(s.grade)}: {toSign} Cambridge links and {s.checked.length} question tags
            </ActionButton>
          </form>
        ) : null}
      </div>
    </Screen>
  );
}

const STRAND: Record<string, string> = { N: "Number", G: "Geometry and measure", S: "Statistics and probability" };
/** "1Nc.01" → "Number · Nc"; a code of another shape is its own group. */
function strandOf(code: string): string {
  const m = /^\d+([A-Z])([a-z])/.exec(code);
  return m ? `${STRAND[m[1]] ?? m[1]} · ${m[1]}${m[2]}` : "Other codes";
}
