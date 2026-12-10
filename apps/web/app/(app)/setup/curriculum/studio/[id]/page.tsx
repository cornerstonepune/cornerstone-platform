import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { Card } from "@/components/cards";
import { Crumbs } from "@/components/crumbs";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { StatusChip, type State } from "@/components/status-chip";
import { KeyValue } from "@/components/key-value";
import { FixButton } from "@/components/studio-fix";
import { RefusedRows, StepRunner } from "@/components/studio-run";
import { requireStaff } from "@/lib/auth";
import { grades } from "@/lib/queries";
import { needRight } from "@/lib/rights";
import { staffNames } from "@/lib/timetable-ui";
import { pauseRun, saveFix, startStep } from "./actions";
import { estimate, kept, names, run, type Row, type Run, type RunStep } from "@/lib/studio";
import type { Column } from "@/lib/ux-rules";

// Curriculum › Studio › one curriculum (#1392, ADR 0211, drawings s3 and s6): the chain on the left, each step with its count and how much
// of the machine's work people kept as is; the chosen step on the right with what it made. Everything is the engine's
// (`GET /studio/builds/{id}`, which checks the `curriculum` right again); this page only draws it.
const STUDIO = "/setup/curriculum/studio";
const n = (v: number | null | undefined) => (v == null ? "–" : v.toLocaleString("en-IN"));
const text = (v: Row[string]) => (v == null ? "" : String(v));

export default async function StudioRunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await needRight("curriculum");
  const me = await requireStaff();
  const { id } = await params;
  const [found, said, grade, who] = await Promise.all([run(me.email, id), names(), grades(), staffNames()]);
  if (!found) notFound();
  const q = await searchParams;
  const step = found.steps.find((s) => s.key === q.step) ?? found.steps.find((s) => s.key === "objectives") ?? found.steps[0];
  const here = `${STUDIO}/${found.id}`;
  const tabs = TABS.filter((t) => t.key === "prompt" || t.key === "fixes" || step[t.key] != null);
  const tab = tabs.find((t) => t.key === q.tab) ?? tabs[0];
  const back = `${here}?step=${step.key}&tab=${tab.key}`;
  const title = `${grade.name(found.grade)} ${said.subject.get(found.subject) ?? found.subject}`;
  const refused = step.refused ?? [];
  const [cost, ...rewrites] = await Promise.all([estimate(me.email, found.id, step.key), ...refused.map((r) => estimate(me.email, found.id, "lessons", text(r.lo)))]);
  const prices = new Map(refused.map((r, i) => [text(r.lo), rewrites[i]?.rupees ?? 0]));
  return (
    <Screen
      stage="Curriculum"
      title={title}
      trail={<Crumbs parts={[{ label: "Curriculum", href: "/setup/curriculum" }, { label: "Studio", href: STUDIO }]} here={title} />}
      purpose={`The machine does every step first; you fix what it made. Source: ${said.source.get(found.source_ref) ?? found.source_ref}.`}
    >
      <div className="grid items-start gap-[var(--space-4)] lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
        <Card>
          <ol aria-label="The chain: steps and gates" className="grid gap-[var(--space-2)]">
            {found.steps.map((s) => (
              <li key={s.key} data-step={s.key} aria-current={s.key === step.key ? "step" : undefined} className="grid gap-[var(--space-0)]">
                <Link href={`${here}?step=${s.key}`} className="font-semibold">
                  {s.name}
                </Link>
                <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">
                  {s.count == null ? "makes no rows" : <><span data-count>{n(s.count)}</span> made</>}
                </span>
                {kept(s) ? <span data-kept className="text-[length:var(--text-label)]">{kept(s)}</span> : null}
              </li>
            ))}
          </ol>
        </Card>
        <section aria-label={step.name} className="grid min-w-0 gap-[var(--space-3)]">
          <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
            <h2 className="font-semibold">{step.name}</h2>
            {cost ? <StepRunner step={step.key} build={found.id} back={back} cost={cost} run={step.run} start={startStep} pause={pauseRun} /> : null}
          </div>
          {refused.length ? <RefusedRows rows={refused} prices={prices} build={found.id} back={back} start={startStep} running={step.run?.state === "running"} /> : null}
          <nav aria-label={`${step.name}: tabs`} className="b-tabs" data-tabs>
            {tabs.map((t) => (
              <Link key={t.key} href={`${here}?step=${step.key}&tab=${t.key}`} className="b-tab" aria-current={t.key === tab.key ? "page" : undefined} data-tab={t.key}>
                {t.label}
                {t.key === "prompt" ? null : <span className="text-[var(--ink-faint)]">{n((t.key === "fixes" ? step.fixes : step[t.key])?.length ?? 0)}</span>}
              </Link>
            ))}
          </nav>
          {tab.key === "answers" ? <Answers run={found} step={step} back={back} /> : null}
          {tab.key === "mappings" ? <Mappings run={found} step={step} back={back} /> : null}
          {tab.key === "prompt" ? <Prompt step={step} /> : null}
          {tab.key === "fixes" ? <Fixes step={step} who={who} /> : null}
        </section>
      </div>
    </Screen>
  );
}

const TABS = [
  { key: "answers", label: "Answers" },
  { key: "mappings", label: "Mappings" },
  { key: "prompt", label: "Prompt" },
  { key: "fixes", label: "Fixes and accuracy" },
] as const;
const table = { limit: 1000, more: { page: 1, href: () => "#" } };
const words = (r: Row, k: string) => (r[k] as string[] | null) ?? [];
const of = (run: Run, key: string) => run.steps.find((s) => s.key === key)?.answers ?? [];

// How well a framework statement fits its objective, as a chip: meets green, partly amber, extends quiet.
const FIT: Record<string, { state: State; words: string }> = {
  meets: { state: "done", words: "meets" },
  partly_meets: { state: "gettingThere", words: "partly" },
  extends: { state: "notYet", words: "extends" },
};
const FITS = Object.entries(FIT).map(([value, f]) => ({ value, label: f.words }));

function OldName({ r }: { r: Row }) {
  return words(r, "old_names").length ? <span data-old-name>{words(r, "old_names").join(", ")}</span> : null;
}

/** Step 4's links (objective ↔ statement, with fit) and step 5's places (objective → unit), each fixed in place behind a Save. */
function Mappings({ run, step, back }: { run: Run; step: RunStep; back: string }) {
  const rows = step.mappings ?? [];
  const base = { build: run.id, step: step.key, kind: "mapping", back };
  if (step.key === "units") {
    const units = of(run, "units").map((u) => ({ value: text(u.code), label: text(u.title) }));
    const columns: Column<Row>[] = [
      { key: "lo", label: "Objective", width: "9rem", value: (r) => text(r.lo) },
      { key: "wording", label: "Wording", value: (r) => text(r.wording) },
      { key: "unit", label: "Unit the machine placed it in", value: (r) => text(r.unit_title) || "Not placed", cell: (r) => <span data-unit={text(r.unit)}>{text(r.unit_title) || "Not placed"}</span> },
    ];
    return rows.length ? (
      <DataTable label={`${step.name}: places`} columns={columns} rows={rows} rowKey={(r) => text(r.lo)} {...table} extras={{ attrs: (r) => ({ "data-row": text(r.lo) }) }}
        actionsWidth="7rem"
        actions={(r) => (units.length ? <FixButton label="Move" title={`Move ${text(r.lo)} to another unit`} intro="It goes to the end of the unit you choose." action={saveFix} hidden={{ ...base, key: text(r.lo) }} fields={[{ name: "unit", label: "Unit", value: text(r.unit), options: units }]} /> : null)}
      />
    ) : (
      <EmptyState>No objective of this grade is placed yet.</EmptyState>
    );
  }
  const statements = of(run, "read").map((s) => ({ value: text(s.code), label: `${text(s.code)} ${text(s.text)}` }));
  const objectives = of(run, "objectives").map((o) => ({ value: text(o.code), label: `${text(o.code)} ${text(o.wording)}` }));
  const columns: Column<Row>[] = [
    { key: "lo", label: "Our objective (its wording)", value: (r) => `${text(r.lo)} ${text(r.wording)}`, cell: (r) => <span><span className="font-semibold">{text(r.lo)}</span> {text(r.wording)}</span> },
    { key: "old", label: "Was called (what educators taught)", keep: true, value: (r) => words(r, "old_names").join(", "), cell: (r) => <OldName r={r} /> },
    { key: "statement", label: "Framework link the machine made", value: (r) => `${text(r.statement)} ${text(r.statement_text)}`, cell: (r) => <span><span className="font-semibold">{text(r.statement)}</span> {text(r.statement_text)}</span> },
    { key: "fit", label: "Fit", status: true, width: "8rem", value: (r) => text(r.fit), cell: (r) => <StatusChip state={FIT[text(r.fit)]?.state ?? "notYet"} words={FIT[text(r.fit)]?.words ?? text(r.fit)} /> },
    { key: "by", label: "Made by", width: "7rem", value: (r) => (r.source === "machine" ? "Machine" : "A person") },
  ];
  return (
    <>
      {objectives.length && statements.length ? (
        <div>
          <FixButton label="Add a link" title="Add a framework link" intro="The machine missed this link; it is kept as a person's." action={saveFix} hidden={{ ...base, key: "new", action: "add" }}
            fields={[{ name: "lo", label: "Objective", options: objectives }, { name: "statement", label: "Statement", options: statements }, { name: "fit", label: "Fit", options: FITS }]} />
        </div>
      ) : null}
      {rows.length ? (
        <DataTable label={`${step.name}: links`} columns={columns} rows={rows} rowKey={(r) => text(r.key)} {...table} extras={{ attrs: (r) => ({ "data-row": text(r.key) }) }}
          actionsWidth="16rem"
          actions={(r) => (
            <span className="flex flex-wrap gap-[var(--space-1)]">
              <FixButton label="Keep" title={`Keep ${text(r.lo)} → ${text(r.statement)}`} intro="The machine got this link right; it stays as it is." action={saveFix} hidden={{ ...base, key: text(r.key), action: "keep" }} />
              {statements.length ? (
                <FixButton label="Change" title={`Change ${text(r.lo)} → ${text(r.statement)}`} intro="The link points at the statement you choose, as a person's link." action={saveFix} hidden={{ ...base, key: text(r.key), action: "change" }}
                  fields={[{ name: "statement", label: "Statement", value: text(r.statement), options: statements }, { name: "fit", label: "Fit", value: text(r.fit), options: FITS }]} />
              ) : null}
              <FixButton label="Remove" title={`Remove ${text(r.lo)} → ${text(r.statement)}`} intro="The objective no longer holds this statement." action={saveFix} hidden={{ ...base, key: text(r.key), action: "remove" }} />
            </span>
          )}
        />
      ) : (
        <EmptyState>The machine made no links for this grade yet.</EmptyState>
      )}
    </>
  );
}

/** The step's prompt, read only here: its purpose, version, whether it is live, and its words. */
function Prompt({ step }: { step: RunStep }) {
  const p = step.prompt;
  if (!p) return <EmptyState>{step.name} runs on no prompt: code or a person does this step.</EmptyState>;
  return (
    <Card>
      <div data-prompt className="grid gap-[var(--space-3)]">
        <KeyValue
          rows={[
            { label: "Purpose", value: p.purpose },
            { label: "Version", value: `v${p.version}`, num: true },
            { label: "Live", value: <StatusChip state={p.active ? "inUse" : "notYet"} words={p.active ? "live" : "not live: no version has passed its bar"} /> },
            { label: "Model", value: p.model },
          ]}
        />
        <pre className="whitespace-pre-wrap text-[length:var(--text-label)]">{p.text}</pre>
      </div>
    </Card>
  );
}

/** What a fix's before or after says, in words: a wording, a link and its fit, a unit, or nothing (removed, or not there before). */
function said(v: Row[string] | Record<string, unknown>, none: string): string {
  if (v == null) return none;
  const o = v as Record<string, unknown>;
  if (o.wording != null) return String(o.wording);
  if (o.statement != null) return `${String(o.statement)} (${FIT[String(o.fit)]?.words ?? String(o.fit)})`;
  if ("unit" in o) return o.unit == null ? "Not placed" : String(o.unit);
  return none;
}

/** The step's fix log: who, when, which row, before → after. Newest first. */
function Fixes({ step, who }: { step: RunStep; who: Map<string, string> }) {
  const rows = step.fixes ?? [];
  if (!rows.length) return <EmptyState>Nobody has fixed this step&apos;s work yet: {kept(step) ?? "it made nothing to keep"}.</EmptyState>;
  const columns: Column<Row>[] = [
    { key: "by", label: "Who", width: "10rem", value: (r) => who.get(text(r.by)) ?? "A member of staff", cell: (r) => <EntityLink kind="staff" id={text(r.by)}>{who.get(text(r.by)) ?? "A member of staff"}</EntityLink> },
    { key: "at", label: "When", width: "10rem", value: (r) => new Date(text(r.at)).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) },
    { key: "key", label: "Row", value: (r) => text(r.key) },
    { key: "kind", label: "Fix", width: "7rem", value: (r) => (r.kind === "answer" ? "Answer" : r.kind === "mapping" ? "Mapping" : "Prompt") },
    { key: "change", label: "Before → after", value: (r) => `${said(r.before, "Not there")} → ${said(r.after, "Removed")}` },
  ];
  return <DataTable label={`${step.name}: fixes`} columns={columns} rows={rows} rowKey={(r) => `${text(r.key)}-${text(r.at)}`} {...table} extras={{ attrs: () => ({ "data-fix": "" }) }} />;
}

// A lesson's status in the school's words, as a state chip: signed and live green, checked waiting on an educator, the rest to do.
const LESSON: Record<string, { state: State; words: string }> = {
  draft: { state: "toDo", words: "Draft" },
  checked: { state: "toSignOff", words: "Checked" },
  signed: { state: "done", words: "Signed" },
  live: { state: "done", words: "Live" },
  sent_back: { state: "fixThis", words: "Sent back" },
  retired: { state: "stopped", words: "Retired" },
};
const OPENS: Record<string, string> = { game: "Game", activity: "Activity", story: "Story", real_task: "Real task" };

const LESSONS: Column<Row>[] = [
  { key: "title", label: "Lesson", value: (r) => text(r.title) },
  { key: "lo", label: "Objective", width: "9rem", value: (r) => text(r.lo) },
  { key: "opens", label: "Opens with", width: "8rem", value: (r) => OPENS[text(r.opens_with)] ?? text(r.opens_with) },
  { key: "minutes", label: "Minutes", num: true, width: "6rem", value: (r) => Number(r.minutes), cell: (r) => <span data-minutes>{n(Number(r.minutes))}</span> },
  {
    key: "status",
    label: "Status",
    status: true,
    width: "9rem",
    value: (r) => text(r.status),
    cell: (r) => {
      const s = LESSON[text(r.status)] ?? { state: "toDo" as State, words: text(r.status) };
      return <StatusChip state={s.state} words={r.pre_educator ? `${s.words}, before educators` : s.words} />;
    },
  },
];

function Answers({ run, step, back }: { run: Run; step: RunStep; back: string }) {
  const rows = step.answers ?? [];
  if (!rows.length) return <EmptyState>This step shows no answers of its own.</EmptyState>;
  if (step.key === "read") {
    const cols: Column<Row>[] = [
      { key: "code", label: "Statement", width: "9rem", value: (r) => text(r.code) },
      { key: "text", label: "Words", value: (r) => text(r.text) },
      { key: "level", label: "Level", width: "8rem", value: (r) => text(r.level) },
    ];
    return <DataTable label={`${step.name}: statements`} columns={cols} rows={rows} rowKey={(r) => text(r.code)} {...table} extras={{ attrs: (r) => ({ "data-row": text(r.code) }) }} />;
  }
  if (step.key === "units") {
    const cols: Column<Row>[] = [
      { key: "ord", label: "Order", num: true, width: "5rem", value: (r) => Number(r.ord) },
      { key: "title", label: "Unit", value: (r) => text(r.title) },
      { key: "status", label: "Status", status: true, width: "9rem", value: (r) => text(r.status), cell: (r) => <StatusChip state={(LESSON[text(r.status)] ?? LESSON.draft).state} words={(LESSON[text(r.status)] ?? LESSON.draft).words} /> },
    ];
    return <DataTable label={`${step.name}: units`} columns={cols} rows={rows} rowKey={(r) => text(r.code)} {...table} extras={{ attrs: (r) => ({ "data-row": text(r.code) }) }} />;
  }
  if (step.key === "lessons")
    return <DataTable label={`${step.name}: lessons`} columns={LESSONS} rows={rows} rowKey={(r) => text(r.code)} limit={rows.length} more={{ page: 1, href: () => "#" }} extras={{ attrs: (r) => ({ "data-row": text(r.code) }) }} />;
  const columns: Column<Row>[] = [
    { key: "code", label: "Objective", width: "9rem", value: (r) => text(r.code) },
    { key: "wording", label: "Wording", value: (r) => text(r.wording), cell: (r) => <span data-wording>{text(r.wording)}</span> },
    { key: "old", label: "Was called (what educators taught)", keep: true, value: (r) => words(r, "old_names").join(", "), cell: (r) => <OldName r={r} /> },
  ];
  return (
    <DataTable label={`${step.name}: answers`} columns={columns} rows={rows} rowKey={(r) => text(r.code)} {...table} extras={{ attrs: (r) => ({ "data-row": text(r.code) }) }}
      actionsWidth="7rem"
      actions={(r) => (
        <FixButton label="Reword" title={`Reword ${text(r.code)}`} intro="Its old name stays beside the new wording." action={saveFix}
          hidden={{ build: run.id, step: step.key, kind: "answer", key: text(r.code), back }} fields={[{ name: "wording", label: "New wording", value: text(r.wording) }]} />
      )}
    />
  );
}
