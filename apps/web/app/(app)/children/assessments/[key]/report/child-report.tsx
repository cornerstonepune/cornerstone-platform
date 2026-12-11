import { Card } from "@/components/cards";
import Link from "@/components/link";
import { StatusChip } from "@/components/status-chip";
import { StackBar } from "@/components/stack-bar";
import { paperHref } from "@/lib/assessment-ui";
import { dateWords } from "@/lib/week";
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
  if (!rest.length) bits.push(`${who} got it on this paper: ${list(got.map(about))}.`);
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

/** One signed-off child's report, as the child's page, the print page and (signed) the parent box draw it (ADR 0203; drawing mock-v3/child.html). */
export function ChildReport({ keyOf, copy, title }: { keyOf: string; copy: ReportCopy; title?: string }) {
  if (!copy.settled)
    return (
      <p data-not-settled>
        Not signed off yet. <Link href={paperHref(keyOf, copy.roll)}>Check this paper</Link>
      </p>
    );
  const t = tally(copy.answers);
  const scored = copy.answers.filter((a) => a.mark !== "left-out");
  const check = toCheck(copy);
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
        {copy.thresholded && copy.parts.length ? <p className="ar-lead" data-summary>{childSummary(copy)}</p> : null}
        {!copy.thresholded ? <p data-no-thresholds className="b-caption">The report&apos;s thresholds are not loaded yet.</p> : null}
        {copy.thresholded && copy.parts.length && !check ? <Boxes copy={copy} /> : null}
        {copy.thresholded && !check && (copy.errors.length || copy.noCause) ? <Mistakes copy={copy} /> : null}
        <Card as="section" tone="quiet" className="ar-box" aria-label="Every question">
          <h3>Every question</h3>
          <div className="ar-qs">
            {copy.answers.map((a) => (
              <div key={a.id} className="ar-qt" data-answer="" data-mark={a.mark}>
                <div>Q{a.label} <span data-mark={a.mark} data-tone={a.mark === "wrong" ? "wait" : undefined}>{a.mark === "right" ? "✓ right" : a.mark === "blank" ? "blank" : a.mark === "left-out" ? "left out" : `✗ ${a.wrote || "?"}`}</span></div>
                <p>{a.asks}</p>
                {a.mark === "right" || a.mark === "left-out" ? null : (
                  <span>{a.right ? `answer ${a.right}` : ""}{a.mark === "working" ? `${a.right ? " · " : ""}wrong, working shown` : ""}{a.mistake ? ` · ${a.mistake}` : ""}</span>
                )}
              </div>
            ))}
          </div>
        </Card>
        <footer className="ar-foot">
          <span>{copy.signedOn ? `Signed off ${dateWords(copy.signedOn)}` : "Signed off"}</span>
          <span>Green: got it on this paper (8 or more in 10). Amber: still working on it.</span>
        </footer>
      </div>
    </Card>
  );
}

/** Strong points, where the effort goes next, and what the paper checked: side by side. */
function Boxes({ copy }: { copy: ReportCopy }) {
  const kinds = copy.parts.flatMap((p) => p.kinds);
  const strong = [
    ...copy.parts.filter((p) => p.verdict === "got-it").map((p) => `${p.right} of ${p.of} right on ${about(p)}.`),
    ...kinds.filter((k) => k.right / k.of >= 0.6 && k.right > 0).map((k) => `Got ${k.right} of the ${k.of} "${lower(k.words)}" questions right.`),
  ];
  const working = copy.answers.filter((a) => a.mark === "working").length;
  const wrongs = copy.answers.filter((a) => a.mark === "working" || a.mark === "wrong").length;
  if (wrongs > 0 && working === wrongs) strong.push(`Showed the working on every wrong answer, so each mistake can be traced.`);
  const next = [
    ...copy.errors.filter((e) => e.code).slice(0, 2).map((e) => ({ k: e.code, b: e.name, t: e.repair, q: e.wrote.map((w) => `Q${w.label}`).join(", ") })),
    ...copy.parts.filter((p) => p.verdict === "not-yet" && !copy.errors.length).map((p) => ({ k: p.code, b: `More practice on ${about(p)}`, t: "", q: "" })),
  ];
  return (
    <div className="ar-row">
      <Card as="section" tone="quiet" className="ar-box" data-box="strong" aria-label="Strong points">
        <h3>✓ Strong points</h3>
        {strong.length ? <ul>{strong.slice(0, 4).map((s) => <li key={s}>{s}</li>)}</ul> : <p className="b-muted">Nothing on this paper yet at the got-it mark.</p>}
      </Card>
      <Card as="section" tone="quiet" className="ar-box" data-box="next" aria-label="Where the effort goes next">
        <h3>→ Where the effort goes next</h3>
        {next.length ? <ul>{next.map((n) => <li key={n.k}><b>{n.b}.</b>{n.t ? ` ${n.t}` : ""}{n.q ? ` (${n.q})` : ""}</li>)}</ul> : <p className="b-muted">Keep going: the next paper checks the same again.</p>}
      </Card>
      <Card as="section" tone="quiet" className="ar-box" data-box="checks" aria-label="What this paper checked">
        <h3>◎ What this paper checked</h3>
        {copy.parts.map((p) => (
          <div key={p.code} className="ar-obj" data-part={p.code} data-verdict={p.verdict}>
            {p.unit ? <span className="ar-unit">{p.unit}</span> : null}
            <b>{p.words.replace(/\.$/, "")}</b>
            {p.objective ? <span data-part-objective hidden>{p.objective}</span> : null}
            <span><StatusChip state={VERDICT_STATE[p.verdict]} /> <span className="b-muted">{p.right} of {p.of}</span></span>
            {p.kinds.map((k) => (
              <div key={k.code} className="ar-kind" data-kind={k.code}>
                <span>{k.words}</span><b>{k.right} of {k.of}</b>
                <div className="ar-kbar"><StackBar parts={[{ state: "markRight", n: k.right, words: "right" }, { state: "markWorking", n: k.of - k.right, words: "not yet" }]} /></div>
              </div>
            ))}
          </div>
        ))}
      </Card>
    </div>
  );
}

const ONE_PART_ANSWER = (w: ErrorSeen["wrote"][number]) => (w.blank ? "left blank" : w.wrote);

/** Each mistake worked back from what the child wrote: the question, the arithmetic, one thing to try. */
function Mistakes({ copy }: { copy: ReportCopy }) {
  const unexplained = copy.answers.filter((a) => (a.mark === "wrong" || a.mark === "working") && !a.code && !a.none);
  return (
    <Card as="section" tone="quiet" className="ar-box" data-errors aria-label="Mistake patterns">
      <h3>Mistake patterns · worked back from what was written</h3>
      <div className="ar-mist">
        {copy.errors.map((e) => {
          const eg = e.wrote.find((w) => w.work.length) ?? e.wrote[0];
          return (
            <div key={e.code} className="ar-mcard" data-error={e.code} data-pattern={e.pattern ? "yes" : "no"}>
              <div className="ar-mh"><b>{e.name}</b><StatusChip state="partGetting" words={`${e.count === 1 ? "once" : `${e.count} times`} · ${e.wrote.map((w) => `Q${w.label}`).join(", ")}`} /></div>
              <p className="ar-q">Q{eg.label}. {eg.asks}</p>
              <div className="ar-work">
                {eg.work.length ? eg.work.map(line) : <span>Wrote {ONE_PART_ANSWER(eg)}{eg.right ? `; the answer is ${eg.right}` : ""}.</span>}
                {eg.stopped ? <span>Gave this step&apos;s number as the answer.</span> : null}
              </div>
              <span className="ar-try">
                {e.pattern ? "" : "Seen once, so it may be a slip. "}
                {e.repair ? <><b>Try:</b> {e.repair}</> : null}
              </span>
            </div>
          );
        })}
        {unexplained.length ? (
          <div className="ar-mcard" data-pattern="none" data-unexplained={unexplained.length}>
            <div className="ar-mh"><b>Wrong, no clear pattern</b><StatusChip state="markBlank" words={unexplained.map((a) => `Q${a.label}`).join(", ")} /></div>
            <div className="ar-work">
              {unexplained.slice(0, 4).map((a) => <span key={a.id}>Q{a.label}: wrote {a.wrote || "?"}{a.right ? `, the answer is ${a.right}` : ""}</span>)}
            </div>
            <span className="ar-try">The working matches no known mistake. Look at {unexplained.length === 1 ? "this question" : "these questions"} on the paper together.</span>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
