import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { ChainStrip } from "@/components/chain-strip";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { StatTiles } from "@/components/stat-tile";
import Link from "@/components/link";
import { SubjectTag } from "@/components/subject-tag";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { grades } from "@/lib/queries";
import { needRight } from "@/lib/rights";
import { builds, madeBy, names, whereIs, type Build } from "@/lib/studio";
import { subjectLook, subjectLooks } from "@/lib/subject-looks";
import type { Column } from "@/lib/ux-rules";

// Curriculum › Studio (#1391, ADR 0211, drawing s1): one row per subject and grade being built, where its chain is and who it waits on.
// The builds and their counts are the engine's (`GET /studio/builds`, which checks the `curriculum` right again); this page only names them.
const HERE = "/setup/curriculum/studio";
const n = (v: number | null) => (v == null ? "–" : v.toLocaleString("en-IN"));

export default async function StudioPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await needRight("curriculum");
  const me = await requireStaff();
  const [list, said, looks, grade] = await Promise.all([builds(me.email), names(), subjectLooks(), grades()]);
  const all = list.map((b) => ({ ...b, where: whereIs(b.steps) }));
  const mine = all.filter((b) => b.where.waiting && b.where.waiting !== "Machine");
  const show = (await searchParams).show === "waiting" ? "waiting" : "";
  const rows = show ? mine : all;
  // past gate 1: the chain's first gate is done
  const pastGate = all.filter((b) => b.steps.some((s, i) => s.kind === "gate" && b.where.states[i] === "done")).length;
  type Row = (typeof rows)[number];
  const columns: Column<Row>[] = [
    { key: "subject", label: "Subject", width: "10rem", value: (b) => said.subject.get(b.subject) ?? b.subject, cell: (b) => <SubjectTag look={subjectLook(looks, b.subject)} words={said.subject.get(b.subject) ?? b.subject} /> },
    { key: "grade", label: "Grade", width: "6rem", value: (b) => grade.name(b.grade) },
    { key: "source", label: "Source", value: (b: Build) => said.source.get(b.source_ref) ?? b.source_ref },
    {
      key: "chain",
      label: "Chain: steps and gates",
      width: "15rem",
      value: (b) => b.where.done,
      cell: (b) => (
        <ChainStrip
          label={`${b.where.done} of ${b.steps.length} done${b.where.now ? `, ${b.where.now.name} waiting on ${b.where.waiting}` : ""}`}
          marks={b.steps.map((s, i) => ({ words: s.name, gate: s.kind === "gate", state: b.where.states[i] }))}
        />
      ),
    },
    { key: "now", label: "Now at", width: "11rem", value: (b) => b.where.now?.name ?? "Done", cell: (b) => <span data-now>{b.where.now?.name ?? "Done"}</span> },
    { key: "waiting", label: "Waiting on", width: "9rem", value: (b) => b.where.waiting ?? "–", cell: (b) => <span data-waiting>{b.where.waiting ?? "–"}</span> },
    { key: "objectives", label: "Objectives", num: true, keep: true, width: "6rem", value: (b) => madeBy(b, "objectives"), cell: (b) => <span data-objectives>{n(madeBy(b, "objectives"))}</span> },
    { key: "lessons", label: "Lessons", num: true, keep: true, width: "6rem", value: (b) => madeBy(b, "lessons"), cell: (b) => <span data-lessons>{n(madeBy(b, "lessons"))}</span> },
  ];
  return (
    <Screen stage="Curriculum" title="Curriculum Studio" purpose="Build a subject's curriculum from a source to lessons and questions. Each row is one subject and grade.">
      {all.length ? (
        <StatTiles
          label="The Studio at a glance"
          stats={[
            { id: "curricula", n: all.length, line: "curricula", icon: "activity" },
            { id: "waiting", n: mine.length, line: "waiting on you", tone: mine.length ? "wait" : "ok" },
            { id: "gate", n: pastGate, line: "past gate 1", tone: pastGate ? "ok" : "quiet" },
          ]}
        />
      ) : null}
      {all.length ? (
        <FilterBar
          action={HERE}
          filters={[]}
          segments={{ name: "show", label: "Which curricula", value: show, all: { value: "", label: "All", count: all.length }, options: [{ value: "waiting", label: "Waiting on you", count: mine.length, state: "wait" }] }}
        />
      ) : null}
      {rows.length ? (
        <DataTable
          label="Curricula being built"
          columns={columns}
          rows={rows}
          rowKey={(b) => b.id}
          limit={rows.length}
          more={{ page: 1, href: () => HERE }}
          extras={{ attrs: (b) => ({ "data-build": b.id }) }}
          actionsWidth="6rem"
          actions={(b) => (
            <Button asChild variant="outline" size="sm">
              <Link href={`${HERE}/${b.id}`}>Open</Link>
            </Button>
          )}
        />
      ) : all.length ? (
        <EmptyState next={{ href: HERE, label: "Show all" }}>Nothing waits on you: every curriculum is with the machine.</EmptyState>
      ) : (
        <EmptyState>
          No curriculum is being built yet. Each one is a subject and grade taken from a source, such as a framework in the school&apos;s library, through
          objectives, units, lessons and questions, with your signature at two gates. Starting one from this page comes next; until then the school&apos;s
          developer starts it.
        </EmptyState>
      )}
    </Screen>
  );
}
