import { Screen } from "@/components/app-frame";
import { CodeTag } from "@/components/chain-strip";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { KindTile } from "@/components/kind-tile";
import { Tip } from "@/components/tip";
import Link from "@/components/link";
import { Panel } from "@/components/parts";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { needRight } from "@/lib/rights";
import { home, library, rupees, startEstimate, type Choice, type Library } from "@/lib/studio";
import type { Column } from "@/lib/ux-rules";
import { priceStrands, startCurriculum } from "./actions";

// Curriculum › Studio › Start a curriculum (#1397, ADR 0211, drawing s2): subject and grade, where it comes from (a framework already in the
// school's library, or the school's own objectives), the whole source or some strands, and the code's estimate for steps 3 to 5; Start makes
// the curriculum and runs those steps, stopping at gate 1. Every choice is a row the engine reads (`GET /studio/library`): a new subject is
// new rows, never a change here. The choice lives in the address, so the page needs no script of its own; the strands ticked go with Start whether or not they were priced.
const STUDIO = "/setup/curriculum/studio";
const HERE = `${STUDIO}/start`;
type Strand = Library["strands"][number];
// One row per place a curriculum can come from: each framework of the subject in the library, then the school's own objectives.
type Source = { kind: "framework" | "objectives"; code: string; name: string; library: string; here: string; chosen: boolean; href: string; use: string };
const list = (v: string | string[] | undefined) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const one = (v: string | string[] | undefined) => list(v)[0] ?? "";

export default async function StartPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await needRight("curriculum");
  const me = await requireStaff();
  const q = await searchParams;
  // with nothing chosen yet, the page opens on the subject and grade of the curriculum most recently started, else the school's first.
  // The engine's answers are asked side by side, never one after another: the builds (`home`) are needed only for that default and for
  // "already started", so they are asked first and read last.
  const builds = home(me.email);
  builds.catch(() => undefined); // read below; this only stops an early failure elsewhere leaving it unhandled
  const [studio, first] = one(q.subject) && one(q.grade) ? [null, null] : await Promise.all([builds, library(me.email, "", "", "")]);
  const last = studio ? [...studio.builds].sort((a, b) => b.started_at.localeCompare(a.started_at))[0] : undefined;
  const subject = one(q.subject) || last?.subject || first?.subjects[0]?.code || "";
  const grade = one(q.grade) || last?.grade || first?.grades[0]?.code || "";
  const source: Choice["source_kind"] = one(q.source) === "objectives" ? "objectives" : "framework";
  // one read gives the subject's frameworks and, when the address names one of them, its strands; a second only when it named none
  const asked = source === "framework" ? one(q.framework) : "";
  let shelf = await library(me.email, subject, grade, asked);
  const framework = source === "framework" ? ((shelf.frameworks.find((f) => f.code === asked) ?? shelf.frameworks[0])?.code ?? "") : "";
  if (framework !== asked) shelf = await library(me.email, subject, grade, framework);
  const lib = shelf; // frameworks and the school's own objectives do not depend on the framework chosen
  const strands = list(q.strands).filter((s) => shelf.strands.some((r) => r.strand === s));
  const choice: Choice = {
    subject,
    grade,
    source_kind: source,
    source_ref: framework,
    strands,
  };
  const [cost, built] = await Promise.all([source === "objectives" || framework ? startEstimate(me.email, choice) : null, builds]);
  const subjectName = shelf.subjects.find((s) => s.code === subject)?.name ?? subject;
  const gradeName = shelf.grades.find((g) => g.code === grade)?.name ?? grade;
  const already = built.builds.find((b) => b.subject === subject && b.grade === grade && b.source_kind === source && b.source_ref === framework);
  const to = (over: Record<string, string>) => `${HERE}?${new URLSearchParams({ subject, grade, source, ...(framework ? { framework } : {}), ...over })}`;
  const columns: Column<Strand>[] = [
    {
      key: "tick",
      label: "Take",
      width: "4rem",
      value: () => "Take",
      cell: (s) => (
        // a thumb's size on a phone card; the laptop row keeps its height
        <label className="inline-flex items-center justify-center max-md:min-h-[var(--tap)] max-md:min-w-[var(--tap)]">
          <input
            type="checkbox"
            name="strands"
            value={s.strand}
            defaultChecked={!strands.length || strands.includes(s.strand)}
            aria-label={`Take ${s.strand}`}
          />
        </label>
      ),
    },
    { key: "strand", label: "Strand", width: "38rem", line: true, value: (s) => s.strand, cell: (s) => <span className="md:whitespace-nowrap">{s.strand}</span>, tip: <Tip term="strand">One area of the framework, such as counting or shapes. Take some strands to try the Studio on a small part first.</Tip> },
    {
      key: "codes",
      label: "Codes",
      width: "10rem",
      value: (s) => s.codes.join(" / "),
      cell: (s) => (
        <span className="md:whitespace-nowrap">
          <CodeTag kind="objective">{s.codes.join(" / ")}</CodeTag>
        </span>
      ),
    },
    {
      key: "statements",
      label: "Statements",
      num: true,
      keep: true,
      width: "7rem",
      value: (s) => s.statements,
      cell: (s) => <span data-statements>{s.statements}</span>,
    },
    {
      key: "objectives",
      label: "Ours already",
      num: true,
      keep: true,
      width: "9rem",
      tip: <Tip term="Ours already">Objectives the school already has for this strand at this grade. The machine writes only the ones still missing.</Tip>,
      value: (s) => s.objectives,
      cell: (s) => <span data-objectives>{s.objectives}</span>,
    },
  ];
  const sources: Source[] = [
    ...lib.frameworks.map((f) => ({
      kind: "framework" as const,
      code: f.code,
      name: f.name.replace(/\s+Curriculum Framework$/i, ""), // every framework is one; the words would only widen the row
      library: `${f.statements.toLocaleString("en-IN")} statements`,
      here: f.levels.length
        ? `${gradeName} uses ${f.levels.join(" + ")} (${f.at_grade.toLocaleString("en-IN")} statements)`
        : `${gradeName} has no level in this framework yet`,
      chosen: source === "framework" && f.code === framework,
      href: to({ source: "framework", framework: f.code }),
      use: "Use this framework",
    })),
    {
      kind: "objectives",
      code: "",
      name: "Our own objectives",
      library: "No source to read",
      here: `${gradeName} ${subjectName}: ${lib.own.objectives.toLocaleString("en-IN")} objectives in ${lib.own.units.toLocaleString("en-IN")} units`,
      chosen: source === "objectives",
      href: `${HERE}?${new URLSearchParams({ subject, grade, source: "objectives" })}`,
      use: "Use our own objectives",
    },
  ];
  const sourceColumns: Column<Source>[] = [
    {
      key: "source",
      label: "Source",
      width: "24rem",
      value: (r) => r.name,
      cell: (r) => (
        <span className="inline-flex items-center gap-[var(--space-2)] md:whitespace-nowrap">
          <KindTile kind="objective" />
          {r.name}
        </span>
      ),
    },
    { key: "library", label: "In the library", width: "11rem", value: (r) => r.library },
    { key: "here", label: "At this grade", width: "26rem", line: true, value: (r) => r.here, cell: (r) => <span className="md:whitespace-nowrap">{r.here}</span> },
  ];
  return (
    <Screen
      stage=""
      title="Start a curriculum"
      purpose="Pick a subject, grade and source. The machine writes objectives, links them and orders units, then stops at gate 1."
      next={{ href: STUDIO, label: "Studio" }}
    >
      <Panel title="1 · Subject, grade and source" label="Subject, grade and source">
        <FilterBar
          action={HERE}
          keep={{ source }}
          filters={[
            {
              name: "subject",
              label: "Subject",
              value: subject,
              required: true,
              all: "",
              options: shelf.subjects.map((s) => [s.code, s.name] as const),
            },
            {
              name: "grade",
              label: "Grade",
              value: grade,
              required: true,
              all: "",
              options: shelf.grades.map((g) => [g.code, g.name] as const),
            },
          ]}
        />
        <DataTable
          label="Where it comes from"
          columns={sourceColumns}
          rows={sources}
          rowKey={(r) => `${r.kind}:${r.code}`}
          limit={sources.length}
          more={{ page: 1, href: () => to({}) }}
          extras={{ attrs: (r) => ({ "data-source": r.kind }) }}
          actionsWidth="12rem"
          actions={(r) =>
            r.chosen ? (
              <StatusChip state="done" words="Chosen" compact round />
            ) : (
              <Button asChild variant="outline" size="sm">
                <Link href={r.href}>{r.use}</Link>
              </Button>
            )
          }
        />
        {!lib.frameworks.length ? <p className="b-muted">The school&apos;s library has no framework for {subjectName} yet.</p> : null}
      </Panel>
      <form action={startCurriculum} className="contents">
        <input type="hidden" name="subject" value={subject} />
        <input type="hidden" name="grade" value={grade} />
        <input type="hidden" name="source" value={source} />
        <input type="hidden" name="framework" value={framework} />
        {source === "framework" && framework ? (
          <Panel title="2 · The whole thing, or some strands?" label="Strands">
            <p className="b-muted">Start small if you want to see it work first. You can add the rest later without redoing these.</p>
            {shelf.strands.length ? (
              <>
                <DataTable
                  label="Strands of the framework at this grade"
                  columns={columns}
                  rows={shelf.strands}
                  rowKey={(s) => s.strand}
                  limit={shelf.strands.length}
                  more={{ page: 1, href: () => to({}) }}
                  extras={{ attrs: (s) => ({ "data-strand": s.strand }) }}
                />
                {shelf.strands.map((s) => (
                  <input key={s.strand} type="hidden" name="every" value={s.strand} />
                ))}
                <Button type="submit" formAction={priceStrands} variant="outline" size="sm">
                  Price the ticked strands
                </Button>
              </>
            ) : (
              <EmptyState>This framework has no statements at {gradeName}&apos;s levels.</EmptyState>
            )}
          </Panel>
        ) : null}
        <Panel title="3 · Start" label="Start">
          <div data-start-estimate className="grid gap-[var(--space-2)]">
            {already ? (
              <div className="flex flex-wrap items-center gap-[var(--space-2)]">
                <span>
                  {gradeName} {subjectName} from this source is already being built.
                </span>
                <Button asChild variant="outline" size="sm">
                  <Link href={`${STUDIO}/${already.id}`}>Open it</Link>
                </Button>
              </div>
            ) : cost ? (
              <>
                <div className="flex flex-wrap items-center gap-[var(--space-2)]">
                  <Button type="submit" data-ux="action">
                    Start · stops at gate 1
                  </Button>
                  <span>
                    Code&apos;s estimate for steps 3 to 5: {rupees(cost.rupees)}
                    {source === "framework" ? ` (${cost.statements.toLocaleString("en-IN")} statements)` : ""}, at worst {rupees(cost.worst_rupees)}. Lessons
                    and questions are priced separately after gate 1{" "}
                    <Tip term="gate 1">The first time a person signs: you read the objectives, links and units the machine made before lessons are written.</Tip>.
                  </span>
                </div>
                {cost.caps.map((c) => (
                  <p key={c.campaign} data-cap={c.campaign} className="b-muted">
                    Campaign {c.campaign}: {rupees(c.spent_inr)} spent of its {rupees(c.cap_inr)} cap; this start could add up to {rupees(c.worst_inr)}
                    {c.spent_inr + c.worst_inr > c.cap_inr ? ", past the cap, so Start will be refused." : "."}
                  </p>
                ))}
                {source === "framework" && shelf.strands.length ? (
                  <p className="b-muted">Start takes the strands ticked above; the price is for the strands last priced.</p>
                ) : null}
              </>
            ) : (
              <span>Choose a framework from the library or the school&apos;s own objectives to see the price.</span>
            )}
          </div>
        </Panel>
      </form>
    </Screen>
  );
}
