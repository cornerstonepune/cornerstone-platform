"use client";

import { Suspense, use } from "react";
import Link from "@/components/link";
import { Panel } from "@/components/parts";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip, type State } from "@/components/status-chip";
import { Card } from "@/components/cards";
import { HANDOVERS, SHARED, STEPS, WORKFLOWS, handsOnTo, type Measure, type Step } from "@/lib/workflows-map";
import { dateWords } from "@/lib/week";

// "How it works": the engine's map (Nimish, 2026-09-22: "a frontend representation … that shows each of the steps as a proper workflow,
// what is working, and how things are connected"), drawn from `workflows.json`, the map the engine's code is held to by
// `tests/test_layout.py`. The page /setup/how-it-works and the footer's dialog (ADR 0187) draw this one component. The map never waits on
// the database: each step's live number arrives on its own (`counts`), and says so when the database did not answer in time.
type Counts = Promise<Record<string, Measure> | null>;

const BUILT: Record<Step["built"], { state: State; words: string }> = {
  live: { state: "done", words: "working" },
  partly: { state: "waiting", words: "partly built" },
  "not built": { state: "notYet", words: "not built yet" },
};
const byNumber = (a: Step, b: Step) => Number(a.code.slice(1)) - Number(b.code.slice(1));

export function EngineMap({ counts, idPrefix = "" }: { counts: Counts; idPrefix?: string }) {
  const count = (b: Step["built"]) => STEPS.filter((s) => s.built === b).length;
  return (
      <div>
        <div className="mb-5">
          <StatTiles
            label="The steps in numbers"
            stats={[
              { n: count("live"), line: "steps working", tone: "ok" },
              { n: count("partly"), line: "steps partly built", tone: "wait" },
              { n: count("not built"), line: "steps not built yet", tone: "quiet" },
              { n: STEPS.filter((s) => !s.subject.any).length, line: "for one subject only today", tone: "wait" },
            ]}
          />
        </div>

        <div className="grid min-w-0 gap-5">
          {WORKFLOWS.map((w) => (
            <section key={w.code} aria-labelledby={`${idPrefix}wf-${w.code}`} className="grid gap-3">
              <div>
                <h2 id={`${idPrefix}wf-${w.code}`} className="text-body">
                  {w.code} · {w.name}
                </h2>
                <p className="text-[length:var(--text-label)] text-basalt/80">
                  {w.does} <span className="fact text-[length:var(--text-caption)] text-basalt/80">{w.folder ?? "no code yet"}</span>
                </p>
              </div>
              <div className="grid gap-[var(--space-2)] lg:grid-cols-2 2xl:grid-cols-3">
                {STEPS.filter((s) => s.workflow === w.code)
                  .sort(byNumber)
                  .map((s) => (
                    <StepCard key={s.code} s={s} counts={counts} idPrefix={idPrefix} />
                  ))}
              </div>
            </section>
          ))}

          <Panel title="What every workflow stands on" aside="shared, not a step">
            <ul className="grid gap-2 text-label">
              {SHARED.map((p) => (
                <li key={p.code}>
                  <b>{p.name}</b> <span className="fact text-[length:var(--text-caption)] text-basalt/80">{p.folder}</span> — {p.does}
                  {!p.subject.any ? <span className="text-basalt/80"> One subject only: {p.subject.note}</span> : null}
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title="How the code connects" aside={`${HANDOVERS.length} connections, each checked`}>
            <p className="b-muted mb-3">
              A workflow reaches another only through one of these. Any other connection fails the engine&rsquo;s layout check before it can be merged.
            </p>
            <ul className="grid gap-2 text-label">
              {HANDOVERS.map((h) => (
                <li key={`${h.from}-${h.to}`}>
                  <span className="fact text-[length:var(--text-caption)]">{h.from}</span> → <span className="fact text-[length:var(--text-caption)]">{h.to}</span>: {h.why}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
  );
}

function StepCard({ s, counts, idPrefix }: { s: Step; counts: Counts; idPrefix: string }) {
  const shown = s.screens.filter((sc) => !sc.includes("[") && !sc.startsWith("/api/"));
  const next = handsOnTo(s);
  const built = BUILT[s.built];
  return (
    <Card as="article" id={`${idPrefix}${s.code}`} aria-labelledby={`${idPrefix}step-${s.code}`} className="scroll-mt-6">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="label">{s.code}</span>
        <h3 id={`${idPrefix}step-${s.code}`} className="text-body">
          {s.name}
        </h3>
        <StatusChip state={built.state} words={built.words} />
        <StatusChip state={s.subject.any ? "done" : "waiting"} words={s.subject.any ? "any subject" : "one subject only"} />
      </div>
      <p className="mt-2 text-[length:var(--text-label)] leading-snug">{s.does}</p>
      <p className="mt-1 text-label text-basalt/80">Who: {s.who}</p>
      <Suspense fallback={<p className="b-muted mt-3" data-counting>Counting…</p>}>
        <StepCount code={s.code} counts={counts} />
      </Suspense>
      {next.length ? (
        <p className="mt-1 text-label">
          Hands on to{" "}
          {next.map((n, i) => (
            <span key={n.code}>
              {i ? ", " : ""}
              <a href={`#${idPrefix}${n.code}`} data-handon>
                {n.code} {n.name}
              </a>
            </span>
          ))}
        </p>
      ) : null}
      {!s.subject.any || s.built !== "live" ? <p className="mt-2 text-label text-basalt/80">{s.subject.note}</p> : null}
      {/* the builders' detail (tables it takes and gives, screen addresses, files) waits behind one press: the code's words, not the school's */}
      <details className="mt-2 text-label">
        <summary className="cursor-pointer text-basalt/80" data-files>Files and commands</summary>
        <p className="mt-2 text-basalt/80">
          Takes <span className="fact">{s.takes.join(", ")}</span> · gives <span className="fact">{s.gives.join(", ")}</span>
        </p>
        {shown.length ? (
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
            <span className="text-basalt/80">Screens:</span>
            {shown.map((sc) => (
              <Link key={sc} href={sc} data-shows>
                {sc}
              </Link>
            ))}
          </p>
        ) : null}
        {s.files.length || s.commands.length ? (
          <ul className="mt-2 grid gap-1">
            {s.files.map((f) => (
              <li key={f} className="fact">
                packages/engine/{f}
              </li>
            ))}
            {s.commands.map((c) => (
              <li key={c} className="fact">
                {c}
              </li>
            ))}
          </ul>
        ) : null}
      </details>
    </Card>
  );
}

function StepCount({ code, counts }: { code: string; counts: Counts }) {
  const live = use(counts);
  if (!live) return <p className="b-muted mt-3" data-not-counted>Not counted: the database was slow. Open it again in a minute.</p>;
  const m = live[code];
  return m ? (
        <p className="mt-2 text-[length:var(--text-label)]" data-measure={code}>
          <span className="font-heading text-title-page">{m.n.toLocaleString("en-IN")}</span> {m.words}
          {m.when ? <span className="text-basalt/80"> · last {dateWords(m.when)}</span> : null}
        </p>
      ) : (
        <p className="mt-3 text-[length:var(--text-label)] text-basalt/80">Nothing to count yet.</p>
      );
}
