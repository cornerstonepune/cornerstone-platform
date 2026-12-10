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
import { CodeTag, StepDot, StepKind } from "@/components/chain-strip";
import { FixButton } from "@/components/studio-fix";
import { RefusedRows, StepRunner } from "@/components/studio-run";
import { requireStaff } from "@/lib/auth";
import { grades } from "@/lib/queries";
import { needRight } from "@/lib/rights";
import { schoolZone } from "@/lib/school-clock";
import { staffNames } from "@/lib/timetable-ui";
import { pauseRun, saveFix, startStep } from "./actions";
import { estimate, kept, names, percent, run, whereIs, type Row, type Run, type RunStep } from "@/lib/studio";
import type { Column } from "@/lib/ux-rules";

// Curriculum › Studio › one curriculum (#1392, ADR 0211, drawings s3 and s6): the chain on the left, each step with where it stands, what does
// it (code, AI, you, gate), its count and, for an AI step, how much of the machine's work people kept as is; the chosen step on the right with
// what it made, one fact to a column. Everything is the engine's (`GET /studio/builds/{id}`, which checks the `curriculum` right again);
// this page only draws it.
const STUDIO = "/setup/curriculum/studio";
const n = (v: number | null | undefined) => (v == null ? "–" : v.toLocaleString("en-IN"));
const text = (v: Row[string]) => (v == null ? "" : String(v));

export default async function StudioRunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await needRight("curriculum");
  const me = await requireStaff();
  const { id } = await params;
  const [found, said, grade, who, zone] = await Promise.all([run(me.email, id), names(), grades(), staffNames(), schoolZone()]);
  if (!found) notFound();
  const q = await searchParams;
  const where = whereIs(found.steps);
  const step = found.steps.find((s) => s.key === q.step) ?? found.steps.find((s) => s.key === "objectives") ?? found.steps[0];
  const here = `${STUDIO}/${found.id}`;
  const tabs = TABS.filter((t) => t.key === "prompt" || t.key === "fixes" || step[t.key] != null);
  const tab = tabs.find((t) => t.key === q.tab) ?? tabs[0];
  const back = `${here}?step=${step.key}&tab=${tab.key}`;
  const view: View = { run: found, step, back, page: Math.max(1, Number(q.page) || 1), href: (n) => `${back}&page=${n}`, runnable: false };
  const title = `${grade.name(found.grade)} ${said.subject.get(found.subject) ?? found.subject}`;
  const refused = step.refused ?? [];
  const [cost, ...rewrites] = await Promise.all([estimate(me.email, found.id, step.key), ...refused.map((r) => estimate(me.email, found.id, "lessons", text(r.lo)))]);
  const prices = new Map(refused.map((r, i) => [text(r.lo), rewrites[i]?.rupees ?? 0]));
  view.runnable = cost != null;
  return (
    <Screen
      stage="Curriculum"
      title={title}
      trail={<Crumbs parts={[{ label: "Curriculum", href: "/setup/curriculum" }, { label: "Studio", href: STUDIO }]} here={title} />}
      purpose={`The machine does every step first; you fix what it made. Source: ${said.source.get(found.source_ref) ?? found.source_ref}.`}
    >
      <div className="grid items-start gap-[var(--space-4)] lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
        <Card>
          <ol aria-label="The chain: steps and gates" data-block="StepList" className="b-steplist">
            {found.steps.map((s, i) => (
              <li key={s.key} data-step={s.key} data-gate={s.kind === "gate" ? "" : undefined} aria-current={s.key === step.key ? "step" : undefined}>
                <StepDot state={where.states[i]} n={s.kind === "gate" ? undefined : found.steps.slice(0, i + 1).filter((x) => x.kind !== "gate").length} />
                <span className="grid min-w-0 gap-[var(--space-0)]">
                  <span className="flex flex-wrap items-center gap-[var(--space-1)]">
                    <Link href={`${here}?step=${s.key}`} className="font-semibold">
                      {s.name}
                    </Link>
                    <span data-kind-tag>
                      <StepKind kind={s.kind} />
                    </span>
                  </span>
                  <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">
                    {s.count == null ? "makes no rows" : <><span data-count>{n(s.count)}</span> {s.kind === "gate" ? "signed" : "made"}</>}
                  </span>
                  {kept(s) ? <span data-kept className="text-[length:var(--text-label)] font-semibold text-[var(--state-ok)]">{kept(s)}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        </Card>
        <section aria-label={step.name} className="grid min-w-0 gap-[var(--space-3)]">
          <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
            <h2 className="flex flex-wrap items-center gap-[var(--space-2)] font-semibold">
              {step.name}
              <StepKind kind={step.kind} />
            </h2>
            {cost ? <StepRunner step={step.key} build={found.id} back={back} cost={cost} run={step.run} start={startStep} pause={pauseRun} /> : null}
          </div>
          {refused.length ? <RefusedRows rows={refused} prices={prices} build={found.id} back={back} start={startStep} running={step.run?.state === "running"} /> : null}
          <nav aria-label={`${step.name}: tabs`} className="b-tabs" data-tabs>
            {tabs.map((t) => (
              <Link key={t.key} href={`${here}?step=${step.key}&tab=${t.key}`} className="b-tab" aria-current={t.key === tab.key ? "page" : undefined} data-tab={t.key}>
                {t.label}
                <span className="text-[var(--ink-faint)]">{t.key === "prompt" ? (step.prompt ? `v${step.prompt.version}` : "none") : n((t.key === "fixes" ? step.fixes : step[t.key])?.length ?? 0)}</span>
              </Link>
            ))}
          </nav>
          {tab.key === "answers" ? <Answers {...view} /> : null}
          {tab.key === "mappings" ? <Mappings {...view} /> : null}
          {tab.key === "prompt" ? <Prompt step={step} edit={SHEETS.has(step.key) ? `${here}/prompt/${step.key}` : null} /> : null}
          {tab.key === "fixes" ? <Fixes {...view} who={who} zone={zone} /> : null}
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
/** What each tab draws from: the build, the chosen step, where a fix comes back to, the page of its table and whether the Studio runs it. */
type View = { run: Run; step: RunStep; back: string; page: number; href: (page: number) => string; runnable: boolean };
const words = (r: Row, k: string) => (r[k] as string[] | null) ?? [];
const of = (run: Run, key: string) => run.steps.find((s) => s.key === key)?.answers ?? [];

// How well a framework statement fits its objective, as a chip: meets green, partly amber, extends quiet.
const FIT: Record<string, { state: State; words: string }> = {
  meets: { state: "done", words: "meets" },
  partly_meets: { state: "gettingThere", words: "partly" },
  extends: { state: "notYet", words: "extends" },
};
const FITS = Object.entries(FIT).map(([value, f]) => ({ value, label: f.words }));

/** The names educators taught an objective by, or "—" where it has none. */
function OldName({ r }: { r: Row }) {
  return words(r, "old_names").length ? <span data-old-name>{words(r, "old_names").join(", ")}</span> : <span className="text-[var(--ink-faint)]">—</span>;
}
const lo = (code: Row[string]) => (
  <span data-lo>
    <CodeTag kind="objective">{text(code)}</CodeTag>
  </span>
);
const statement = (code: Row[string]) => (
  <span data-statement>
    <CodeTag kind="assessment">{text(code)}</CodeTag>
  </span>
);
const OBJECTIVE: Column<Row> = { key: "lo", label: "Objective", width: "9rem", value: (r) => text(r.lo), cell: (r) => lo(r.lo) };
const WORDING: Column<Row> = { key: "wording", label: "Wording", value: (r) => text(r.wording), cell: (r) => <span data-wording>{text(r.wording)}</span> };
const OLD: Column<Row> = { key: "old", label: "Was called (what educators taught)", keep: true, value: (r) => words(r, "old_names").join(", "), cell: (r) => <OldName r={r} /> };

/** Step 4's links (objective ↔ statement, with fit) and step 5's places (objective → unit), each fixed in place behind a Save. */
function Mappings({ run, step, back, page, href }: View) {
  const rows = step.mappings ?? [];
  const base = { build: run.id, step: step.key, kind: "mapping", back };
  if (step.key === "units") {
    const units = of(run, "units").map((u) => ({ value: text(u.code), label: text(u.title) }));
    const columns: Column<Row>[] = [
      OBJECTIVE,
      WORDING,
      { key: "unit", label: "Unit it is in", value: (r) => text(r.unit_title) || "Not placed", cell: (r) => <span data-unit={text(r.unit)}>{text(r.unit_title) || "Not placed"}</span> },
    ];
    return rows.length ? (
      <DataTable label={`${step.name}: places`} columns={columns} rows={rows} rowKey={(r) => text(r.lo)} more={{ page, href }} extras={{ attrs: (r) => ({ "data-row": text(r.lo) }) }}
        actionsWidth="7rem"
        actions={(r) => (units.length ? <FixButton label="Move" title={`Move ${text(r.lo)} to another unit`} intro="It goes to the end of the unit you choose. A signed unit is sent back first." action={saveFix} hidden={{ ...base, key: text(r.lo) }} fields={[{ name: "unit", label: "Unit", value: text(r.unit), options: units }]} /> : null)}
      />
    ) : (
      <EmptyState>No objective of this grade is placed yet. Press Start on this step to place them in units.</EmptyState>
    );
  }
  const statements = of(run, "read").map((s) => ({ value: text(s.code), label: `${text(s.code)} ${text(s.text)}` }));
  const objectives = of(run, "objectives").map((o) => ({ value: text(o.code), label: `${text(o.code)} ${text(o.wording)}` }));
  const columns: Column<Row>[] = [
    OBJECTIVE,
    WORDING,
    OLD,
    { key: "statement", label: "Statement", width: "7rem", value: (r) => text(r.statement), cell: (r) => statement(r.statement) },
    { key: "statement_text", label: "Statement says", value: (r) => text(r.statement_text) },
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
        <DataTable label={`${step.name}: links`} columns={columns} rows={rows} rowKey={(r) => text(r.key)} more={{ page, href }} extras={{ attrs: (r) => ({ "data-row": text(r.key) }) }}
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
        <EmptyState>The machine made no links for this grade yet. Press Start on this step to link each objective to the framework.</EmptyState>
      )}
    </>
  );
}

// The AI steps whose prompt is a locked core plus a subject sheet (#1394): their sheet is changed on the step's prompt page (#1395).
const SHEETS = new Set(["objectives", "link", "lessons", "questions", "checker"]);

/** The step's prompt, read only here: the step it belongs to and its version, whether it is live, its model and its words; and, for a step
 *  with a subject sheet, the way to the page where the sheet is changed, tried, scored and made live. */
function Prompt({ step, edit }: { step: RunStep; edit: string | null }) {
  const p = step.prompt;
  if (!p) return <EmptyState>{step.name} runs on no prompt: code or a person does this step. Its answers and mappings are fixed on their own tabs.</EmptyState>;
  return (
    <Card>
      <div data-prompt className="grid gap-[var(--space-3)]">
        <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
          <h3 data-prompt-name className="font-semibold">{`${step.name} · v${p.version}`}</h3>
          {edit ? (
            <Link href={edit} data-edit-sheet>
              Change the subject sheet
            </Link>
          ) : null}
        </div>
        <KeyValue
          rows={[
            { label: "Live", value: <StatusChip state={p.active ? "inUse" : "notYet"} words={p.active ? "live" : "not live: no version has passed its bar"} /> },
            { label: "Model", value: p.model },
          ]}
        />
        <pre className="whitespace-pre-wrap text-[length:var(--text-label)]">{p.text}</pre>
      </div>
    </Card>
  );
}

/** What a fix's before or after says, in words: a wording, a lesson's line, a link and its fit, a unit, or nothing (removed, or not there before). */
function said(v: Row[string] | Record<string, unknown>, none: string, units: Map<string, string>): string {
  if (v == null) return none;
  const o = v as Record<string, unknown>;
  if (o.wording != null) return String(o.wording);
  if (o.text != null) return o.line != null ? `${String(o.part)} line ${String(o.line)}: ${String(o.text)}` : String(o.text);
  if (o.statement != null) return `${String(o.statement)} (${FIT[String(o.fit)]?.words ?? String(o.fit)})`;
  if ("unit" in o) return o.unit == null ? "Not placed" : (units.get(String(o.unit)) ?? String(o.unit));
  return none;
}

/** The row a fix changed, in words: an objective's wording, or a link as the objective's wording → the statement's words. */
function rowWords(r: Row, run: Run): string {
  const wording = new Map(of(run, "objectives").map((o) => [text(o.code), text(o.wording)]));
  const says = new Map(of(run, "read").map((s) => [text(s.code), text(s.text)]));
  const key = text(r.key);
  if (r.table === "objective_statement") {
    const [objective, , st] = key.split("/");
    return `${wording.get(objective) ?? objective} → ${says.get(st) ?? st}`;
  }
  return wording.get(key) ?? key;
}

/** The step's kept share by the prompt version that made its rows, then its fix log: who, when, which row, before, after. Newest first. */
function Fixes({ run, step, who, zone, page, href }: View & { who: Map<string, string>; zone: string }) {
  const rows = step.fixes ?? [];
  const versions = step.by_version ?? [];
  const units = new Map(of(run, "units").map((u) => [text(u.code), text(u.title)]));
  const byVersion: Column<(typeof versions)[number]>[] = [
    { key: "version", label: "Made by version", value: (v) => v.version ?? "Version not recorded" },
    { key: "made", label: "Made", num: true, width: "6rem", value: (v) => v.made },
    { key: "kept", label: "Kept as is", num: true, width: "7rem", value: (v) => v.kept },
    { key: "share", label: "AI kept as is", num: true, width: "8rem", value: (v) => v.accuracy, cell: (v) => percent(v.accuracy) },
  ];
  const columns: Column<Row>[] = [
    { key: "by", label: "Who", width: "10rem", value: (r) => who.get(text(r.by)) ?? "A member of staff", cell: (r) => <EntityLink kind="staff" id={text(r.by)}>{who.get(text(r.by)) ?? "A member of staff"}</EntityLink> },
    { key: "at", label: "When", width: "10rem", value: (r) => new Date(text(r.at)).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: zone }) },
    { key: "row", label: "Row", value: (r) => rowWords(r, run), cell: (r) => <span data-row-words>{rowWords(r, run)}</span> },
    { key: "kind", label: "Fix", width: "7rem", value: (r) => (r.kind === "answer" ? "Answer" : r.kind === "mapping" ? "Mapping" : "Prompt") },
    { key: "before", label: "Before", value: (r) => said(r.before, "Not there", units), cell: (r) => <span data-before>{said(r.before, "Not there", units)}</span> },
    { key: "after", label: "After", value: (r) => said(r.after, "Removed", units), cell: (r) => <span data-after>{said(r.after, "Removed", units)}</span> },
  ];
  return (
    <>
      {versions.length ? (
        <DataTable label={`${step.name}: kept by version`} columns={byVersion} rows={versions} rowKey={(v) => v.version ?? "unknown"} more={{ page: 1, href }} extras={{ attrs: (v) => ({ "data-version": v.version ?? "" }) }} />
      ) : null}
      {rows.length ? (
        <DataTable label={`${step.name}: fixes`} columns={columns} rows={rows} rowKey={(r) => `${text(r.key)}-${text(r.at)}`} more={{ page, href }} extras={{ attrs: () => ({ "data-fix": "" }) }} />
      ) : (
        <EmptyState>Nobody has fixed this step&apos;s work yet{kept(step) ? ` (${kept(step)})` : ""}. Fix a row on its Answers or Mappings tab; each fix is kept here.</EmptyState>
      )}
    </>
  );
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
  { key: "lo", label: "Objective", width: "9rem", value: (r) => text(r.lo), cell: (r) => lo(r.lo) },
  { key: "title", label: "Lesson", value: (r) => text(r.title) },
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

function Answers({ run, step, back, page, href, runnable }: View) {
  const rows = step.answers ?? [];
  const table = { more: { page, href } };
  if (!rows.length)
    return step.kind === "gate" ? (
      <EmptyState next={{ href: "/setup/curriculum/sign-off", label: "Open sign-off" }}>Nothing is signed at this gate yet. Sign the grade&apos;s rows on Curriculum › Sign-off.</EmptyState>
    ) : (
      <EmptyState>{runnable ? "This step has written nothing yet. Press Start above to run it." : "This step shows no answers of its own; its work shows on the next step's tabs."}</EmptyState>
    );
  if (step.key === "read") {
    const cols: Column<Row>[] = [
      { key: "code", label: "Statement", width: "9rem", value: (r) => text(r.code), cell: (r) => statement(r.code) },
      { key: "text", label: "Statement says", value: (r) => text(r.text) },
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
  if (step.key === "lessons") {
    // each lesson opens its own page (#1396): read it in order, change a line, sign it
    const open = (r: Row) => <Link href={`${STUDIO}/${run.id}/lessons/${encodeURIComponent(text(r.code))}`} data-lesson-link>{text(r.title)}</Link>;
    const columns = LESSONS.map((c) => (c.key === "title" ? { ...c, cell: open } : c));
    return <DataTable label={`${step.name}: lessons`} columns={columns} rows={rows} rowKey={(r) => text(r.code)} {...table} extras={{ attrs: (r) => ({ "data-row": text(r.code) }) }} />;
  }
  const columns: Column<Row>[] = [{ ...OBJECTIVE, key: "code", value: (r) => text(r.code), cell: (r) => lo(r.code) }, WORDING, OLD];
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
