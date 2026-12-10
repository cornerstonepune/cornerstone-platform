"use client";

import { Suspense, use } from "react";
import Link from "@/components/link";
import { Section } from "@/components/section";
import { DataTable } from "@/components/data-table";
import type { Column } from "@/lib/ux-rules";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip, type State } from "@/components/status-chip";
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

export function EngineMap({ counts, idPrefix = "", builders = false }: { counts: Counts; idPrefix?: string; builders?: boolean }) {
  const count = (b: Step["built"]) => STEPS.filter((s) => s.built === b).length;
  const wf = new Map(WORKFLOWS.map((w) => [w.code, w]));
  const order = new Map(WORKFLOWS.map((w, i) => [w.code, i]));
  const steps = [...STEPS].sort((a, b) => (order.get(a.workflow) ?? 99) - (order.get(b.workflow) ?? 99) || byNumber(a, b));
  // one table of the steps (ADR 0213: one list a view, no group rows across it): the workflow is a column of its own
  const columns: Column<Step>[] = [
    {
      key: "workflow", label: "Workflow", width: "11rem", value: (s) => s.workflow,
      cell: (s) => <span data-workflow={s.workflow}><b>{s.workflow}</b> <span className="text-[var(--ink-muted)]">{wf.get(s.workflow)?.name}</span></span>,
    },
    {
      key: "step", label: "Step", keep: true, value: (s) => s.name,
      cell: (s) => (
        <div className="grid gap-[var(--space-0)]">
          <span id={`${idPrefix}${s.code}`} className="scroll-mt-6"><b>{s.code} {s.name}</b></span>
          <span className="text-[length:var(--text-label)] text-[var(--ink-muted)] max-md:hidden">{firstLine(s.does)}</span>
        </div>
      ),
    },
    {
      key: "built", label: "Now · who", width: "10rem", value: (s) => BUILT[s.built].words,
      cell: (s) => (
        <div className="grid justify-items-start gap-[var(--space-0)]">
          <StatusChip state={BUILT[s.built].state} words={BUILT[s.built].words} />
          {s.subject.any ? null : <StatusChip state="waiting" words="one subject only" />}
          <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{s.who}</span>
        </div>
      ),
    },
    {
      key: "made", label: "Made so far", width: "10rem", value: (s) => s.code,
      cell: (s) => (
        <Suspense fallback={<span className="b-muted" data-counting>Counting…</span>}>
          <StepCount code={s.code} counts={counts} />
        </Suspense>
      ),
    },
    {
      key: "next", label: "Hands on to", width: "12rem", value: (s) => handsOnTo(s).length,
      cell: (s) => (
        <div className="grid gap-[var(--space-0)]">
          {handsOnTo(s).map((n) => (
            <a key={n.code} href={`#${idPrefix}${n.code}`} data-handon>
              {n.code} {n.name}
            </a>
          ))}
        </div>
      ),
    },
  ];
  return (
    <div className="grid min-w-0 gap-[var(--space-4)]">
      <StatTiles
        label="The steps in numbers"
        stats={[
          { n: count("live"), line: "steps working", tone: "ok" },
          { n: count("partly"), line: "steps partly built", tone: "wait" },
          { n: count("not built"), line: "steps not built yet", tone: "quiet" },
          { n: STEPS.filter((s) => !s.subject.any).length, line: "for one subject only today", tone: "wait" },
        ]}
      />
      <Section title="The steps" count={steps.length} label="The steps" why="Each workflow in the order the school agreed; a step hands on to the steps that take what it gives.">
        <DataTable label="The steps" columns={columns} rows={steps} rowKey={(s) => s.code} limit={steps.length} more={{ page: 1, href: () => "#" }} wide
          extras={{ attrs: (s) => ({ "data-step": s.code, "data-workflow": s.workflow }) }} />
      </Section>
      {/* the builders' map (each step's tables, screens, files and commands; the shared parts; the checked connections) is code
          words, not the school's: it is its own view, ?builders=1, so the school's table stays one screen */}
      {builders ? (
      <>
      <Section title="Each step's files and commands" label="Files and commands">
        <div className="grid gap-[var(--space-3)] lg:grid-cols-2">
          {steps.map((s) => <StepFiles key={s.code} s={s} />)}
        </div>
      </Section>
      <div className="grid gap-[var(--space-4)] lg:grid-cols-2">
        <Section title="What every workflow stands on" aside="shared, not a step">
          <ul className="grid gap-2 text-label">
            {SHARED.map((p) => (
              <li key={p.code}>
                <b>{p.name}</b> <span className="fact text-[length:var(--text-caption)] text-basalt/80">{p.folder}</span> — {p.does}
                {!p.subject.any ? <span className="text-basalt/80"> One subject only: {p.subject.note}</span> : null}
              </li>
            ))}
          </ul>
        </Section>
        <Section title="How the code connects" aside={`${HANDOVERS.length} connections, each checked`}>
          <p className="b-muted mb-3">A workflow reaches another only through one of these. Any other connection fails the engine&rsquo;s layout check before it can be merged.</p>
          <ul className="grid gap-2 text-label">
            {HANDOVERS.map((h) => (
              <li key={`${h.from}-${h.to}`}>
                <span className="fact text-[length:var(--text-caption)]">{h.from}</span> → <span className="fact text-[length:var(--text-caption)]">{h.to}</span>: {h.why}
              </li>
            ))}
          </ul>
        </Section>
      </div>
      </>
      ) : (
        <Link href="/setup/how-it-works?builders=1" data-builders className="inline-flex min-h-[var(--tap)] items-center text-[length:var(--text-label)]">For builders: each step&rsquo;s files and commands, and how the code connects</Link>
      )}
    </div>
  );
}

/** A step's first sentence, for the table; the whole of it waits in the step's detail. */
const firstLine = (t: string) => (t.match(/^.*?[.;:](?=\s|$)/)?.[0] ?? t).replace(/[;:]$/, ".");

/** A step's builders' detail (what it takes and gives, its screens, files and commands): the code's words, on the builders' view. */
function StepFiles({ s }: { s: Step }) {
  const shown = s.screens.filter((sc) => !sc.includes("[") && !sc.startsWith("/api/"));
  return (
    <article aria-label={`${s.code} ${s.name}`} data-files={s.code} className="text-label">
      <h3 className="font-semibold">{s.code} {s.name}</h3>
      {firstLine(s.does) !== s.does ? <p className="mt-2">{s.does}</p> : null}
      <p className="mt-2 text-basalt/80">
        Takes <span className="fact">{s.takes.join(", ")}</span> · gives <span className="fact">{s.gives.join(", ")}</span>
      </p>
      {!s.subject.any || s.built !== "live" ? <p className="mt-1 text-basalt/80">{s.subject.note}</p> : null}
      {shown.length ? (
        <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
          {shown.map((sc) => (
            <Link key={sc} href={sc} data-shows>
              {sc}
            </Link>
          ))}
        </p>
      ) : null}
      <ul className="mt-2 grid gap-1">
        {s.files.map((f) => (
          <li key={f} className="fact">packages/engine/{f}</li>
        ))}
        {s.commands.map((c) => (
          <li key={c} className="fact">{c}</li>
        ))}
      </ul>
    </article>
  );
}

function StepCount({ code, counts }: { code: string; counts: Counts }) {
  const live = use(counts);
  if (!live) return <span className="b-muted" data-not-counted>Not counted: the database was slow.</span>;
  const m = live[code];
  return m ? (
        <span className="grid text-[length:var(--text-label)]" data-measure={code}>
          <span><b className="num">{m.n.toLocaleString("en-IN")}</b> {m.words}</span>
          {m.when ? <span className="text-basalt/80">last {dateWords(m.when)}</span> : null}
        </span>
      ) : (
        <span className="text-[length:var(--text-label)] text-basalt/80">Nothing to count yet.</span>
      );
}
