import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { Card } from "@/components/cards";
import { Crumbs } from "@/components/crumbs";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { StatusChip, type State } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { grades } from "@/lib/queries";
import { needRight } from "@/lib/rights";
import { kept, names, run, type Row, type RunStep } from "@/lib/studio";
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
  const [found, said, grade] = await Promise.all([run(me.email, id), names(), grades()]);
  if (!found) notFound();
  const q = await searchParams;
  const step = found.steps.find((s) => s.key === q.step) ?? found.steps.find((s) => s.key === "objectives") ?? found.steps[0];
  const here = `${STUDIO}/${found.id}`;
  const title = `${grade.name(found.grade)} ${said.subject.get(found.subject) ?? found.subject}`;
  return (
    <Screen
      stage="Curriculum"
      title={title}
      trail={<Crumbs parts={[{ label: "Curriculum", href: "/setup/curriculum" }, { label: "Studio", href: STUDIO }]} here={title} />}
      purpose={`The machine does every step first; you fix what it made. Source: ${said.source.get(found.source_ref) ?? found.source_ref}.`}
    >
      <div className="grid items-start gap-[var(--space-4)] min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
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
          <h2 className="font-semibold">{step.name}</h2>
          <Answers step={step} />
        </section>
      </div>
    </Screen>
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

function Answers({ step }: { step: RunStep }) {
  const rows = step.answers ?? [];
  if (!rows.length) return <EmptyState>This step shows no answers of its own.</EmptyState>;
  if (step.key === "lessons")
    return <DataTable label={`${step.name}: lessons`} columns={LESSONS} rows={rows} rowKey={(r) => text(r.code)} limit={rows.length} more={{ page: 1, href: () => "#" }} extras={{ attrs: (r) => ({ "data-row": text(r.code) }) }} />;
  const columns: Column<Row>[] = [
    { key: "code", label: "Objective", width: "9rem", value: (r) => text(r.code) },
    { key: "wording", label: "Wording", value: (r) => text(r.wording), cell: (r) => <span data-wording>{text(r.wording)}</span> },
    {
      key: "old",
      label: "Was called (what educators taught)",
      keep: true,
      value: (r) => (r.old_names as string[]).join(", "),
      cell: (r) => ((r.old_names as string[]).length ? <span data-old-name>{(r.old_names as string[]).join(", ")}</span> : null),
    },
  ];
  return <DataTable label={`${step.name}: answers`} columns={columns} rows={rows} rowKey={(r) => text(r.code)} limit={rows.length} more={{ page: 1, href: () => "#" }} extras={{ attrs: (r) => ({ "data-row": text(r.code) }) }} />;
}
