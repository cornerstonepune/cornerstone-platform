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
import {
  home,
  madeBy,
  names,
  rupees,
  waitsOn,
  whereIs,
  type Build,
} from "@/lib/studio";
import { subjectLook, subjectLooks } from "@/lib/subject-looks";
import type { Column } from "@/lib/ux-rules";

// Curriculum › Studio (#1391, ADR 0211, drawing s1): one row per subject and grade being built, where its chain is and who it waits on.
// The builds and their counts are the engine's (`GET /studio/builds`, which checks the `curriculum` right again); this page only names them.
const HERE = "/setup/curriculum/studio";
const n = (v: number | null) => (v == null ? "–" : v.toLocaleString("en-IN"));
// A framework said short, its publisher's word and its number ("Cambridge 0096"), so every row stays one line; the full name shows on hover
// and on the build. A name with no number is said whole.
const shortSource = (name: string) => {
  const m = /^(\S+).*?\b(\d{3,})\b/.exec(name);
  return m ? `${m[1]} ${m[2]}` : name;
};

export default async function StudioPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await needRight("curriculum");
  const me = await requireStaff();
  const [studio, said, looks, grade] = await Promise.all([
    home(me.email),
    names(),
    subjectLooks(),
    grades(),
  ]);
  const all = studio.builds.map((b) => ({ ...b, where: whereIs(b.steps) }));
  // waiting on you: a wait on a role the signed-in person holds (a person's step on the Curriculum lead, a gate on its signer)
  const mine = all.filter((b) => waitsOn(studio.me, b, b.where.waiting));
  const going = all.filter((b) => b.where.running);
  const q = await searchParams;
  const show = q.show === "waiting" || q.show === "running" ? q.show : "";
  const rows = show === "waiting" ? mine : show === "running" ? going : all;
  const page = Math.max(1, Number(q.page) || 1);
  const pageHref = (n: number) =>
    `${HERE}?${new URLSearchParams({ ...(show ? { show } : {}), page: String(n) })}`;
  const caps = studio.spend.caps.map((c) => rupees(c.cap_inr)).join(" + ");
  // past gate 1: the chain's first gate is done
  const pastGate = all.filter((b) =>
    b.steps.some((s, i) => s.kind === "gate" && b.where.states[i] === "done"),
  ).length;
  type Row = (typeof rows)[number];
  const columns: Column<Row>[] = [
    {
      key: "subject",
      label: "Subject",
      width: "9rem",
      value: (b) => said.subject.get(b.subject) ?? b.subject,
      cell: (b) => (
        <SubjectTag
          look={subjectLook(looks, b.subject)}
          words={said.subject.get(b.subject) ?? b.subject}
        />
      ),
    },
    {
      key: "grade",
      label: "Grade",
      width: "6rem",
      value: (b) => grade.name(b.grade),
    },
    {
      key: "source",
      label: "Source",
      width: "9rem",
      value: (b: Build) =>
        shortSource(said.source.get(b.source_ref) ?? b.source_ref),
      cell: (b: Build) => (
        <span
          className="whitespace-nowrap"
          title={said.source.get(b.source_ref) ?? b.source_ref}
        >
          {shortSource(said.source.get(b.source_ref) ?? b.source_ref)}
        </span>
      ),
    },
    {
      key: "chain",
      label: "Chain: steps and gates",
      width: "15rem",
      value: (b) => b.where.done,
      cell: (b) => (
        <ChainStrip
          label={`${b.where.done} of ${b.steps.length} done${b.where.running ? `, ${b.where.running.name} running` : ""}${b.where.now ? `, ${b.where.now.name} waiting on ${b.where.waiting}` : ""}`}
          marks={b.steps.map((s, i) => ({
            words: s.name,
            gate: s.kind === "gate",
            state: b.where.states[i],
          }))}
        />
      ),
    },
    {
      key: "now",
      label: "Now at · waiting on",
      width: "15rem",
      value: (b) => b.where.now?.name ?? "Done",
      cell: (b) => (
        <span className="whitespace-nowrap">
          <span data-now>{b.where.now?.name ?? "Done"}</span>
          {b.where.waiting ? (
            <>
              {" · "}
              <span data-waiting>{b.where.waiting}</span>
            </>
          ) : null}
        </span>
      ),
    },
    {
      key: "objectives",
      label: "Objectives",
      num: true,
      keep: true,
      width: "6rem",
      value: (b) => madeBy(b, "objectives"),
      cell: (b) => <span data-objectives>{n(madeBy(b, "objectives"))}</span>,
    },
    {
      key: "lessons",
      label: "Lessons",
      num: true,
      keep: true,
      width: "6rem",
      value: (b) => madeBy(b, "lessons"),
      cell: (b) => <span data-lessons>{n(madeBy(b, "lessons"))}</span>,
    },
    {
      key: "spent",
      label: "Spent",
      num: true,
      keep: true,
      width: "6rem",
      value: (b) => b.spent_inr ?? 0,
      cell: (b) => <span data-spent>{rupees(b.spent_inr ?? 0)}</span>,
    },
  ];
  return (
    <Screen
      stage=""
      title="Curriculum Studio"
      purpose="Build a subject's curriculum from a source to lessons and questions. Each row is one subject and grade."
      action={
        <Button asChild>
          <Link href={`${HERE}/start`}>Start a curriculum</Link>
        </Button>
      }
    >
      {all.length ? (
        <StatTiles
          label="The Studio at a glance"
          stats={[
            {
              id: "curricula",
              n: all.length,
              line: "curricula",
              icon: "activity",
            },
            {
              id: "waiting",
              n: mine.length,
              line: "waiting on you",
              tone: mine.length ? "wait" : "ok",
            },
            {
              id: "gate",
              n: pastGate,
              line: "past gate 1",
              tone: pastGate ? "ok" : "quiet",
            },
            {
              id: "spent",
              value: rupees(studio.spend.month_inr),
              line: caps
                ? `spent this month · cap ${caps}`
                : "spent this month · no campaign cap",
              icon: "activity",
            },
          ]}
        />
      ) : null}
      {all.length ? (
        <FilterBar
          action={HERE}
          filters={[]}
          segments={{
            name: "show",
            label: "Which curricula",
            value: show,
            all: { value: "", label: "All", count: all.length },
            options: [
              {
                value: "waiting",
                label: "Waiting on you",
                count: mine.length,
                state: "wait",
              },
              { value: "running", label: "Running", count: going.length },
            ],
          }}
        />
      ) : null}
      {rows.length ? (
        <DataTable
          label="Curricula being built"
          columns={columns}
          rows={rows}
          rowKey={(b) => b.id}
          more={{ page, href: pageHref }}
          extras={{ attrs: (b) => ({ "data-build": b.id }) }}
          actionsWidth="6rem"
          actions={(b) => (
            <Button asChild variant="outline" size="sm">
              <Link href={`${HERE}/${b.id}`}>Open</Link>
            </Button>
          )}
        />
      ) : all.length ? (
        <EmptyState next={{ href: HERE, label: "Show all" }}>
          {show === "running"
            ? "No step is running now. Open a curriculum and press Start on a step to run it."
            : "Nothing waits on you: every wait is the machine's or another person's."}
        </EmptyState>
      ) : (
        <EmptyState>
          No curriculum is being built yet. Each one is a subject and grade
          taken from a source, such as a framework in the school&apos;s library,
          through objectives, units, lessons and questions, with your signature
          at two gates. Start one with Start a curriculum.
        </EmptyState>
      )}
    </Screen>
  );
}
