import type { ReactNode } from "react";
import { Card } from "@/components/cards";
import Link from "@/components/link";
import { StatusChip } from "@/components/status-chip";
import { dateWords } from "@/lib/week";
import { DataTable } from "@/components/data-table";
import type { SignedNote } from "@/lib/assessment-note";
import { tally, type ErrorSeen, type ReportAnswer, type ReportCopy, type Verdict, type WorkStep } from "@/lib/queries-assessment-report";
import "./report.css";

export const VERDICT_STATE = { "got-it": "partGot", "getting-there": "partGetting", "not-yet": "partNotYet" } as const satisfies Record<Verdict, "partGot" | "partGetting" | "partNotYet">;
const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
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
  // counts only: the skills are named in the fold under part 2, the patterns in plain words above it
  const got = c.parts.filter((p) => p.verdict === "got-it").length;
  const rest = c.parts.length - got;
  if (c.parts.length === 1) return got ? `${who} got it on the skill this paper checked.` : `${who} is still working on the skill this paper checked.`;
  return `${who} got it on ${got} of the ${c.parts.length} skills this paper checked${rest ? `, and is still working on ${rest}` : ""}.`;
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
export type ReportNote = { signed: SignedNote | null; signer: string | null; zone: string; workspace?: ReactNode; /** the workspace holds a note (draft or signed), so it is the part on screen */ hasNote?: boolean; /** signing the draft, at the foot of the report */ signBar?: ReactNode };

/** One signed-off child's report on one assessment, in three parts (Nimish, 16 Dec 2026): 1. the summary (topic, questions, right, not right);
 *  2. what the answers tell us (strong points, where the effort goes next, one thing to try at home: the educator's signed note, inside the report);
 *  3. every question in one table (the question, the right answer, what the child wrote, the likely mistake, what it tells us).
 *  The child's page, the print page and the class's print-all draw it. */
export function ChildReport({ copy, title, note }: { copy: ReportCopy; title?: string; note?: ReportNote }) {
  if (!copy.settled)
    return (
      <p data-not-settled>
        Not signed off yet. <Link href={copy.paper}>Check this paper</Link>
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
            <div data-tone={t.right ? "ok" : undefined}><dt>Right</dt><dd data-fact="right">{t.right}</dd></div>
            <div data-tone={t.scored > t.right ? "wait" : undefined}><dt>Not right</dt><dd data-fact="not-right">{t.scored - t.right}{t.blank ? <small> ({t.blank} left blank)</small> : null}</dd></div>
          </dl>
          {copy.thresholded && copy.parts.length ? <p className="ar-lead" data-summary>{childSummary(copy)}</p> : null}
          {!copy.thresholded ? <p data-no-thresholds className="b-caption">The report&apos;s thresholds are not loaded yet.</p> : null}
        </section>
        <section className="ar-part" aria-label="What the answers tell us" data-part-of-report="tells">
          <h2 className="ar-h"><span>2</span> What {name}&apos;s answers tell us</h2>
          {check ? (
            <p className="b-muted">Too many answers are blank to read this paper. Check the paper&apos;s photo first.</p>
          ) : (
            <>
              <Patterns copy={copy} name={name} />
              <Tells copy={copy} name={name} note={note} />
            </>
          )}
          {copy.thresholded && copy.parts.length && !check ? <Checks copy={copy} /> : null}
        </section>
        <section className="ar-part" aria-label="Question by question" data-part-of-report="questions">
          <h2 className="ar-h"><span>3</span> Question by question</h2>
          <Questions copy={copy} />
        </section>
        {note?.signBar ? <div className="ar-signbar b-stickbar print:hidden">{note.signBar}</div> : null}
        <footer className="ar-foot">
          <span>{copy.signedOn ? `Answers signed off ${dateWords(copy.signedOn)}` : "Answers signed off"}</span>
          <span>Green: got it on this paper (8 or more in 10). Amber: still working on it.</span>
        </footer>
      </div>
    </Card>
  );
}

/** Each skill the paper checked, folded: the objectives' own words are for the educator; the pattern lines above say it for a parent. */
function Checks({ copy }: { copy: ReportCopy }) {
  const got = copy.parts.filter((p) => p.verdict === "got-it").length;
  return (
    <Card as="section" tone="quiet" className="ar-box" data-box="checks" aria-label="Each skill this paper checked">
      <details>
        <summary className="ar-fold">Each skill this paper checked <span className="b-muted">· got it on {got} of {copy.parts.length}</span></summary>
        <div className="ar-objs">
          {copy.parts.map((p) => (
            <div key={p.code} className="ar-obj" data-part={p.code} data-verdict={p.verdict}>
              {p.unit ? <span className="ar-unit">{p.unit}</span> : null}
              <b>{p.words.replace(/^the child\s+/i, "").replace(/^./, (c) => c.toUpperCase()).replace(/\.$/, "")}</b>
              {p.objective ? <span data-part-objective hidden>{p.objective}</span> : null}
              <span><StatusChip state={VERDICT_STATE[p.verdict]} /> <span className="b-muted">{p.right} of {p.of}</span></span>
            </div>
          ))}
        </div>
      </details>
    </Card>
  );
}

/** The kind of question an answer is, in a parent's words: a word problem, else the sum's operation, else none (a pattern, an order). */
const OP_WORDS: Record<string, string> = { "+": "adding", "-": "taking away", "×": "times tables and multiplying", "÷": "sharing and dividing" };
const SIGN: Record<string, string> = { "+": "+", "-": "-", "−": "-", "–": "-", "×": "×", "*": "×", "÷": "÷" };
export const questionKind = (a: ReportAnswer): string | null => {
  if (a.kind || a.asks.trim().split(/\s+/).filter((w) => /[a-z]{2,}/i.test(w)).length >= 6) return "word problems";
  // a bare sum: its spec's operation, else the first sign written in it (old questions carry no spec)
  const op = a.op ?? SIGN[a.asks.match(/[+\-−–×*÷]/)?.[0] ?? ""] ?? null;
  return op ? (OP_WORDS[op] ?? null) : null;
};

/** What the paper shows, as a parent reads it (Nimish, 16 Dec 2026: "that description should be about a pattern"): where the child is
 *  steady and where the effort goes, by kind of question, and the one mistake to watch. Counted by code from the marks, never written by a model. */
export function patternLines(c: ReportCopy, name: string): { k: "steady" | "working" | "watch"; text: string }[] {
  const kinds = new Map<string, { right: number; of: number }>();
  for (const a of c.answers) {
    if (a.mark === "left-out") continue;
    const k = questionKind(a);
    if (!k) continue;
    const t = kinds.get(k) ?? { right: 0, of: 0 };
    t.of += 1;
    if (a.mark === "right") t.right += 1;
    kinds.set(k, t);
  }
  const all = [...kinds].map(([k, t]) => ({ k, ...t }));
  const say = (xs: typeof all) => list(xs.map((x) => `${x.k} (${x.right} of ${x.of})`));
  const steady = all.filter((x) => x.of >= 2 && x.right / x.of >= 0.8).sort((a, b) => b.of - a.of);
  const working = all.filter((x) => x.right / x.of < 0.6).sort((a, b) => a.right / a.of - b.right / b.of);
  const out: { k: "steady" | "working" | "watch"; text: string }[] = [];
  if (steady.length) out.push({ k: "steady", text: `${name} is steady on ${say(steady.slice(0, 3))}.` });
  if (working.length) out.push({ k: "working", text: `The effort goes next to ${say(working.slice(0, 2))}.` });
  const top = c.errors[0];
  if (top) out.push({ k: "watch", text: `A mistake to watch: ${lower(top.name)}${top.pattern ? ` (${top.count} times on this paper)` : " (seen once, so it may be a slip)"}.` });
  return out;
}

function Patterns({ copy, name }: { copy: ReportCopy; name: string }) {
  const lines = patternLines(copy, name);
  if (!lines.length) return null;
  return (
    <ul className="ar-patterns" data-patterns aria-label="What this paper shows">
      {lines.map((l) => <li key={l.k} data-pattern-line={l.k}>{l.text}</li>)}
    </ul>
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
  // no note yet: the workspace says so and offers to write one; the printed page says the note awaits a signature
  if (!note.hasNote)
    return (
      <>
        <div className="print:hidden grid gap-[var(--space-3)]">{signedView}{note.workspace}</div>
        <div className="hidden print:block">{signedView ?? fromMarks}</div>
      </>
    );
  // the child's own page: the educator reads, edits and signs the note right here (signed, it shows with its signature);
  // the printed page carries only signed words, or the marks alone
  return (
    <>
      <div className="print:hidden">{note.workspace}</div>
      <div className="hidden print:block">{signedView ?? fromMarks}</div>
    </>
  );
}

/** No signed note yet: the pattern lines above are the marks' own read; the note's three parts wait for an educator's signature. */
function FromMarks({ name }: { copy: ReportCopy; name: string }) {
  return (
    <div data-note-in-report="awaiting">
      <p className="b-muted" data-note-awaiting>
        Awaiting an educator&apos;s signature: the note for {name}&apos;s parents (where {name} is, where the effort goes next and one thing to try
        at home) appears here once an educator has read it and signed it.
      </p>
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
      rows={rows}
      rowKey={(r) => r.id}
      extras={{ attrs: (r) => ({ "data-answer": "", "data-q": r.label }) }}
      columns={[
        { key: "q", label: "Q", width: "3.5rem", value: (r) => `Q${r.label}` },
        { key: "asks", label: "Question", value: (r) => r.asks, line: true, cell: (r) => (/[a-z]{2,}/i.test(r.asks) ? r.asks : <span className="whitespace-nowrap">{r.asks}</span>) },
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
