import type { ReactNode } from "react";
import { Card } from "@/components/cards";
import Link from "@/components/link";
import { StatusChip } from "@/components/status-chip";
import { paperHref } from "@/lib/assessment-ui";
import { dateWords } from "@/lib/week";
import { DataTable } from "@/components/data-table";
import type { SignedNote } from "@/lib/assessment-note";
import { tally, type ErrorSeen, type PartResult, type ReportAnswer, type ReportCopy, type Verdict, type WorkStep } from "@/lib/queries-assessment-report";
import "./report.css";

export const VERDICT_STATE = { "got-it": "partGot", "getting-there": "partGetting", "not-yet": "partNotYet" } as const satisfies Record<Verdict, "partGot" | "partGetting" | "partNotYet">;
const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
/** An objective's title said as what the child does: "The child solves …" -> "solves …". */
const doing = (p: PartResult) => lower(p.words.replace(/^the child\s+/i, "").replace(/\.$/, ""));
/** A part in a sentence: an objective as what the child does, a skill by its name in quotes. */
const about = (p: PartResult) => (p.objective ? `how the child ${doing(p)}` : `"${p.words}"`);
/** A paper with more than this share blank is not read for a verdict: the scan or the reading may be the gap, not the child (ADR 0203 item 3). */
export const BLANK_CHECK = 0.4;
export const toCheck = (c: ReportCopy) => {
  const t = tally(c.answers);
  return t.scored > 0 && t.blank / t.scored > BLANK_CHECK;
};

/** One plain sentence for a child's paper (ADR 0203): where the child is, by objective and kind of story, and the commonest worked-back mistake. */
export function childSummary(c: ReportCopy): string {
  if (!c.parts.length) return "";
  const who = c.name || "This child";
  const t = tally(c.answers);
  if (toCheck(c)) return `${t.blank} of ${t.scored} answers are blank. Check the paper's photo before reading this report.`;
  const got = c.parts.filter((p) => p.verdict === "got-it");
  const rest = c.parts.filter((p) => p.verdict !== "got-it");
  const kinds = c.parts.flatMap((p) => p.kinds);
  const bestKind = kinds.filter((k) => k.right / k.of >= 0.6).sort((a, b) => b.right / b.of - a.right / a.of)[0];
  const top = c.errors.find((e) => e.count > 1) ?? null;
  const bits: string[] = [];
  // a paper that checks many things is said in counts: the names are listed under "What this paper checked"
  if (c.parts.length > 3) bits.push(`${who} got it on ${got.length} of the ${c.parts.length} things this paper checked${rest.length ? `, and is still working on ${rest.length}` : ""}.`);
  else if (!rest.length) bits.push(`${who} got it on this paper: ${list(got.map(about))}.`);
  else if (got.length) bits.push(`Got it on this paper: ${list(got.map(about))}. Still working on ${list(rest.map(about))}.`);
  else if (bestKind) bits.push(`${who} does best on "${lower(bestKind.words)}" (${bestKind.right} of ${bestKind.of}).`);
  else bits.push(`${who} got ${t.right} of ${t.scored} right.`);
  if (top) bits.push(`One mistake shows up ${top.count} times: ${lower(top.name)}.`);
  return bits.join(" ");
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

const initials = (name: string, roll: string) => (name ? name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() : roll);
const line = (s: WorkStep) => (
  <span key={`${s.a}${s.op}${s.b}`}>
    {s.a} {s.op} {s.b} = <span data-v={s.got === s.right ? "right" : "got"}>{s.got}</span>
    {s.got !== s.right ? <> (should be <span data-v="right">{s.right}</span>)</> : null}
  </span>
);

/** The three parts of what the answers tell us, as an educator signed them (ADR 0196); the report shows nothing else as signed. */
export type ReportNote = { signed: SignedNote | null; signer: string | null; zone: string; workspace?: ReactNode; /** the workspace holds a note (draft or signed), so it is the part on screen */ hasNote?: boolean };

/** One signed-off child's report on one assessment, in three parts (Nimish, 16 Dec 2026): 1. the summary (topic, questions, right, not right);
 *  2. what the answers tell us (strong points, where the effort goes next, one thing to try at home: the educator's signed note, inside the report);
 *  3. every question in one table (the question, the right answer, what the child wrote, the likely mistake, what it tells us).
 *  The child's page, the print page and the class's print-all draw it. */
export function ChildReport({ keyOf, copy, title, note }: { keyOf: string; copy: ReportCopy; title?: string; note?: ReportNote }) {
  if (!copy.settled)
    return (
      <p data-not-settled>
        Not signed off yet. <Link href={paperHref(keyOf, copy.roll)}>Check this paper</Link>
      </p>
    );
  const t = tally(copy.answers);
  const scored = copy.answers.filter((a) => a.mark !== "left-out");
  const check = toCheck(copy);
  const units = [...new Set(copy.parts.map((p) => p.unit).filter((u): u is string => !!u))];
  const topic = units.length ? units.join(", ") : copy.parts.length ? copy.parts.map((p) => p.words.replace(/\.$/, "")).slice(0, 3).join(", ") : (title ?? "");
  const name = copy.name || "The child";
  return (
    <Card as="article" flush className="ar-sheet" data-child-sheet={copy.roll}>
      <header className="ar-band">
        <div className="ar-who">
          <span className="ar-av" aria-hidden>{initials(copy.name, copy.roll)}</span>
          <div>
            <div className="ar-name">{copy.name || `Sr. No. ${copy.roll}`}</div>
            <div className="ar-meta">Sr. No. {copy.roll}{title ? ` · ${title}` : ""}{copy.level ? ` · ${copy.level} paper` : ""}{copy.signedOn ? ` · ${dateWords(copy.signedOn)}` : ""}</div>
          </div>
        </div>
        <div className="ar-score" data-score>
          <div className="ar-big" data-stat="right">{t.right} <small>of {t.scored} right</small></div>
          <div className="ar-strip" aria-label="Every question, in order">
            {scored.map((a) => <span key={a.id} className="ar-sq" data-mark={a.mark} title={`Q${a.label}: ${a.mark}`}>{a.label}</span>)}
          </div>
        </div>
      </header>
      <div className="ar-body">
        <section className="ar-part" aria-label="Summary" data-part-of-report="summary">
          <h2 className="ar-h"><span>1</span> Summary</h2>
          <dl className="ar-facts" data-facts>
            <div><dt>Topic</dt><dd data-fact="topic">{topic || "Not linked to a topic yet"}</dd></div>
            <div><dt>Questions</dt><dd data-fact="questions">{t.scored}</dd></div>
            <div data-tone="ok"><dt>Right</dt><dd data-fact="right">{t.right}</dd></div>
            <div data-tone="wait"><dt>Not right</dt><dd data-fact="not-right">{t.scored - t.right}{t.blank ? <small> ({t.blank} left blank)</small> : null}</dd></div>
          </dl>
          {copy.thresholded && copy.parts.length ? <p className="ar-lead" data-summary>{childSummary(copy)}</p> : null}
          {!copy.thresholded ? <p data-no-thresholds className="b-caption">The report&apos;s thresholds are not loaded yet.</p> : null}
        </section>
        <section className="ar-part" aria-label="What the answers tell us" data-part-of-report="tells">
          <h2 className="ar-h"><span>2</span> What {name}&apos;s answers tell us</h2>
          {check ? (
            <p className="b-muted">Too many answers are blank to read this paper. Check the paper&apos;s photo first.</p>
          ) : (
            <Tells copy={copy} name={name} note={note} />
          )}
          {copy.thresholded && copy.parts.length && !check ? <Checks copy={copy} /> : null}
        </section>
        <section className="ar-part" aria-label="Question by question" data-part-of-report="questions">
          <h2 className="ar-h"><span>3</span> Question by question</h2>
          <Questions copy={copy} />
        </section>
        <footer className="ar-foot">
          <span>{copy.signedOn ? `Answers signed off ${dateWords(copy.signedOn)}` : "Answers signed off"}</span>
          <span>Green: got it on this paper (8 or more in 10). Amber: still working on it.</span>
        </footer>
      </div>
    </Card>
  );
}

/** What the paper checked: each objective (else skill) with where the child is on it. */
function Checks({ copy }: { copy: ReportCopy }) {
  return (
    <Card as="section" tone="quiet" className="ar-box" data-box="checks" aria-label="What this paper checked">
      <h3>◎ What this paper checked</h3>
      <div className="ar-objs">
        {copy.parts.map((p) => (
          <div key={p.code} className="ar-obj" data-part={p.code} data-verdict={p.verdict}>
            {p.unit ? <span className="ar-unit">{p.unit}</span> : null}
            <b>{p.words.replace(/\.$/, "")}</b>
            {p.objective ? <span data-part-objective hidden>{p.objective}</span> : null}
            <span><StatusChip state={VERDICT_STATE[p.verdict]} /> <span className="b-muted">{p.right} of {p.of}</span></span>
          </div>
        ))}
      </div>
    </Card>
  );
}

const signedWhen = (at: string, zone: string) => {
  const t = new Date(at).toLocaleString("en-CA", { timeZone: zone, hour12: false });
  return `${dateWords(t.slice(0, 10))} ${t.slice(12, 17)}`;
};

/** Part 2. Signed: the educator's three parts, word for word, with whose name is on them. Not signed: what the marks themselves show
 *  (strong points, where the effort goes next, worked out by code from the answers) and the home part waiting for the signature, never a draft's
 *  words; on the child's own page an educator reads, edits and signs the draft right here (`workspace`). */
function Tells({ copy, name, note }: { copy: ReportCopy; name: string; note?: ReportNote }) {
  const put = (s: string) => s.replaceAll("[child]", name);
  const signed = note?.signed ?? null;
  const signedView = signed ? (
    <div data-note-in-report="signed">
      <div className="ar-row">
        {([["strong", "where_now", `✓ Where ${name} is`], ["next", "effort_next", "→ Where the effort goes next"], ["home", "at_home", "⌂ One thing to try at home"]] as const).map(([box, part, head]) => (
          <Card key={box} as="section" tone="quiet" className="ar-box" data-box={box} aria-label={head}>
            <h3>{head}</h3>
            {signed.words[part].length ? <ul>{signed.words[part].map((b) => <li key={b}>{put(b)}</li>)}</ul> : <p className="b-muted">Nothing in this part.</p>}
          </Card>
        ))}
      </div>
      <p className="b-caption" data-note-signed-by>Signed by {note?.signer ?? signed.by}, {note ? signedWhen(signed.at, note.zone) : dateWords(signed.at.slice(0, 10))}. These are the words {name}&apos;s parents see.</p>
    </div>
  ) : null;
  const fromMarks = <FromMarks copy={copy} name={name} />;
  if (!note?.workspace) return signedView ?? fromMarks;
  if (!note.hasNote) return <>{signedView ?? fromMarks}{note.workspace}</>;
  // the child's own page: the educator reads, edits and signs the note right here (signed, it shows with its signature);
  // the printed page carries only signed words, or the marks alone
  return (
    <>
      <div className="print:hidden">{note.workspace}</div>
      <div className="hidden print:block">{signedView ?? fromMarks}</div>
    </>
  );
}

/** Strong points and where the effort goes next, worked out by code from the marks alone, until an educator signs the note. */
function FromMarks({ copy, name }: { copy: ReportCopy; name: string }) {
  const kinds = copy.parts.flatMap((p) => p.kinds);
  const strong = [
    ...copy.parts.filter((p) => p.verdict === "got-it").map((p) => `${p.right} of ${p.of} right on ${about(p)}.`),
    ...kinds.filter((k) => k.right / k.of >= 0.6 && k.right > 0).map((k) => `Got ${k.right} of the ${k.of} "${lower(k.words)}" questions right.`),
  ];
  const working = copy.answers.filter((a) => a.mark === "working").length;
  const wrongs = copy.answers.filter((a) => a.mark === "working" || a.mark === "wrong").length;
  if (wrongs > 0 && working === wrongs) strong.push(`Showed the working on every wrong answer, so each mistake can be traced.`);
  const rights = copy.answers.filter((a) => a.mark === "right").map((a) => `Q${a.label}`);
  if (!strong.length && rights.length) strong.push(`Right on ${list(rights)}.`);
  const next = [
    ...copy.errors.filter((e) => e.code).slice(0, 2).map((e) => ({ k: e.code, b: e.name, t: e.repair, q: e.wrote.map((w) => `Q${w.label}`).join(", ") })),
    ...copy.parts.filter((p) => p.verdict !== "got-it" && !copy.errors.length).map((p) => ({ k: p.code, b: `More practice on ${about(p)}`, t: "", q: "" })),
  ];
  return (
    <div data-note-in-report="awaiting">
      <div className="ar-row">
        <Card as="section" tone="quiet" className="ar-box" data-box="strong" aria-label="Strong points">
          <h3>✓ Strong points</h3>
          {strong.length ? <ul>{strong.slice(0, 4).map((s) => <li key={s}>{s}</li>)}</ul> : <p className="b-muted">Nothing on this paper yet at the got-it mark.</p>}
        </Card>
        <Card as="section" tone="quiet" className="ar-box" data-box="next" aria-label="Where the effort goes next">
          <h3>→ Where the effort goes next</h3>
          {next.length ? <ul>{next.map((n) => <li key={n.k}><b>{n.b}.</b>{n.t ? ` ${n.t}` : ""}{n.q ? ` (${n.q})` : ""}</li>)}</ul> : <p className="b-muted">Keep going: the next paper checks the same again.</p>}
        </Card>
        <Card as="section" tone="quiet" className="ar-box" data-box="home" aria-label="One thing to try at home" data-awaiting>
          <h3>⌂ One thing to try at home</h3>
          <p className="b-muted">Comes with the educator&apos;s note for {name}&apos;s parents, once an educator has read it and signed it.</p>
        </Card>
      </div>
      <p className="b-caption" data-note-awaiting>Awaiting an educator&apos;s signature: these two parts are worked out from the marks alone.</p>
    </div>
  );
}

type Row = ReportAnswer & { err: ErrorSeen | null; work: ErrorSeen["wrote"][number] | null; /** the question this mistake was first explained on */ sameAs: string | null };
const WROTE: Record<ReportAnswer["mark"], string> = { right: "✓", working: "✗", wrong: "✗", blank: "", "left-out": "" };

/** Part 3: every question in one table, in paper order. The likely mistake is the one a person named (worked back from what was written
 *  where the engine could); what it tells us is the school's own description of that mistake and one thing to try. */
function Questions({ copy }: { copy: ReportCopy }) {
  const rows: Row[] = copy.answers.map((a) => {
    const err = a.code ? (copy.errors.find((e) => e.code === a.code) ?? null) : null;
    const first = err ? err.wrote[0]?.label : undefined;
    return { ...a, err, work: err?.wrote.find((w) => w.label === a.label) ?? null, sameAs: first && first !== a.label ? first : null };
  });
  const wrong = (r: Row) => r.mark === "wrong" || r.mark === "working";
  // on a phone a card shows its first five cells only, unless a column is kept: the mistake and what it tells us are the point of the table
  const keep = rows.some(wrong);
  return (
    <DataTable<Row>
      label="Question by question"
      wide
      rows={rows}
      rowKey={(r) => r.id}
      extras={{ attrs: (r) => ({ "data-answer": "", "data-q": r.label }) }}
      columns={[
        { key: "q", label: "Q", width: "3.5rem", value: (r) => `Q${r.label}` },
        { key: "asks", label: "Question", value: (r) => r.asks, line: true },
        { key: "right", label: "Right answer", width: "8rem", value: (r) => r.right },
        {
          key: "wrote", label: "Wrote", width: "9rem", value: (r) => r.wrote || r.mark,
          tone: (r) => (r.mark === "right" ? "ok" : wrong(r) ? "wait" : null),
          cell: (r) => (
            <span data-mark={r.mark} data-tone={wrong(r) ? "wait" : undefined}>
              {r.mark === "blank" ? "left blank" : r.mark === "left-out" ? "left out" : `${WROTE[r.mark]} ${r.wrote || "?"}`}
              {r.mark === "working" ? <small className="ar-sub">wrong, working shown</small> : null}
            </span>
          ),
        },
        {
          key: "mistake", label: "Likely mistake", width: "18rem", line: true, keep,
          value: (r) => (wrong(r) ? (r.mistake ?? (r.none ? "slip" : "unclear")) : null),
          cell: (r) => (wrong(r) ? <Mistake r={r} /> : null),
        },
        {
          key: "tells", label: "What it tells us", width: "20rem", line: true, keep,
          value: (r) => (r.mark === "right" || r.mark === "left-out" ? null : r.mark),
          cell: (r) => <Tell r={r} />,
        },
      ]}
    />
  );
}

function Mistake({ r }: { r: Row }) {
  if (!r.mistake) return <span className="b-muted" data-mistake="none">{r.none ? "A slip: a person found no mistake in the thinking" : "No known mistake matches what was written"}</span>;
  return (
    <span className="ar-mist-cell" data-mistake={r.code ?? ""}>
      <b>{r.mistake}</b>
      {r.work?.work.length ? <span className="ar-work">{r.work.work.map(line)}{r.work.stopped ? <span>Gave this step&apos;s number as the answer.</span> : null}</span> : null}
      {r.err ? <small className="ar-sub">{r.err.pattern ? `Seen ${r.err.count} times on this paper` : "Seen once, so it may be a slip"}</small> : null}
    </span>
  );
}

function Tell({ r }: { r: Row }) {
  if (r.mark === "right" || r.mark === "left-out") return null;
  if (r.mark === "blank") return <span className="b-muted">Left blank, so there is no thinking to read. Ask about it.</span>;
  if (!r.err) return <span className="b-muted">Look at this question on the paper together: the working shows where it went off.</span>;
  if (r.sameAs) return <span className="b-muted">The same mistake as Q{r.sameAs}.</span>;
  return (
    <span className="ar-tell">
      {r.err.description ? <span>{r.err.description}</span> : null}
      {r.err.repair ? <span className="ar-try"><b>Try:</b> {r.err.repair}</span> : null}
    </span>
  );
}
