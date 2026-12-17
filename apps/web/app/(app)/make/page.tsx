import { redirect } from "next/navigation";
import Link from "@/components/link";
import { ActionLink } from "@/components/ui/action";
import { Section } from "@/components/section";
import { Tip } from "@/components/tip";
import { FilterBar } from "@/components/filter-bar";
import { Screen } from "@/components/app-frame";
import { deadline } from "@/lib/deadline";
import { grades } from "@/lib/queries";
import { homeByClass } from "@/lib/queries-make";
import { classPacksWaiting } from "@/lib/queries-today";
import { schoolWeek } from "@/lib/school-clock";
import { weekWords } from "@/lib/week";
import { requireStaff } from "@/lib/auth";
import { workScope } from "@/lib/reach";
import { classState, ClassesTable, PacksTable, type ClassLine } from "./classes-table";
import { needRight } from "@/lib/rights";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const STAGES: Record<string, string> = {
  toApprove: "To approve",
  done: "Approved",
  waiting: "Not enough work yet",
};

// Home assessments (goals/m1-make-papers.yaml, goals/uxn5-print-and-give.yaml): each class's home papers for the week,
// proposed by the engine from each child's own map, and the class papers waiting for a person. A class opens where they
// are approved, and where a paper is chosen for any one child. An educator who teaches one class opens on it
// (goals/ux5b-make-and-marking.yaml).
export default async function MakePapers({ searchParams }: Props) {
  await needRight("assessments");
  const scope = await workScope(await requireStaff());
  const q = await searchParams;
  if (scope.classes?.length === 1) redirect(`/make/${encodeURIComponent(scope.classes[0])}`);
  const [classes, allPacks, g] = await deadline(Promise.all([homeByClass(undefined, scope), classPacksWaiting(scope), grades()]));
  // children in no class come back as one row with no section: it has no class page to open (it linked to /make/null, 17 Dec audit)
  const lines: ClassLine[] = classes.filter((c) => c.section).map((c) => ({
    section: c.section,
    band: c.band,
    grade: g.name(c.band),
    children: c.children,
    proposed: c.proposed,
    approved: c.approved,
    tooFew: c.children - c.proposed - c.approved,
  }));
  const f = {
    class: q.class && lines.some((c) => c.section === q.class) ? q.class : undefined,
    grade: q.grade && lines.some((c) => c.grade === q.grade) ? q.grade : undefined,
    status: q.status && q.status in STAGES ? q.status : undefined,
  };
  const shown = lines.filter((c) => (!f.class || c.section === f.class) && (!f.grade || c.grade === f.grade) && (!f.status || classState(c) === f.status));
  const packs = allPacks
    .filter((p) => (!f.class || p.section === f.class) && (!f.grade || g.name(p.band) === f.grade))
    .map((p) => ({ ...p, grade: g.name(p.band) }));
  const first = allPacks[0];
  const week_ = weekWords(await schoolWeek());
  // one table at a time (ADR 0213, P6: summaries are filter tags with counts over one table)
  const view = q.view === "papers" ? "papers" : "home";
  return (
    <Screen
      stage="Home assessments"
      title="Assessments"
      purpose="Home assessments: each child's paper this week, and class papers waiting for you. Nothing prints until approved."
      action={
        first ? (
          <ActionLink
            kind="sign"
            primary
            href={`/children/assessments?class=${encodeURIComponent(first.section)}&week=${encodeURIComponent(first.week)}&kind=${first.kind}`}
          >
            Approve class papers
          </ActionLink>
        ) : (
          <ActionLink kind="make" primary href="/children/assessments?make=class&kind=assessment&way=same">
            Make an assessment
          </ActionLink>
        )
      }
      next={{ href: "/children/assessments", label: "Assessments" }}
    >
      <FilterBar
        action="/make"
        filters={[
          {
            name: "class",
            label: "Class",
            value: f.class,
            all: "Every class",
            options: lines.map((c) => [c.section, c.section] as const),
          },
          {
            name: "grade",
            label: "Grade",
            value: f.grade,
            all: "Every grade",
            options: [...new Set(lines.map((c) => c.grade))].map((x) => [x, x] as const),
          },
          {
            name: "status",
            label: "Status",
            value: f.status,
            all: "Any status",
            options: Object.entries(STAGES),
          },
        ]}
        segments={{
          name: "view",
          label: "Show",
          value: view === "papers" ? "papers" : undefined,
          all: { value: "", label: "Home assessments", count: shown.length },
          options: [
            {
              value: "papers",
              label: "Class papers to approve",
              count: packs.length,
              state: packs.length ? "wait" : undefined,
            },
          ],
        }}
      />
      {view === "home" ? (
        <Section
          title={
            <>
              Home assessments
              <Tip term="home assessment">
                One paper per child to do at home: one skill, the weakest they are working on, at a level where their mistake can show. A child with nothing red
                or amber is stretched one level up on their strongest skill.
              </Tip>
            </>
          }
          count={shown.length}
          why={`${week_}. Open a class to approve, or to choose a different paper for any child.`}
          label="Home assessments this week"
        >
          <ClassesTable rows={shown} />
          {shown.length === 0 ? <p className="note">Nothing matches these filters.</p> : null}
        </Section>
      ) : (
        <Section
          title={
            <>
              Class papers
              <Tip term="class paper">
                One paper the whole class does in school, a practice or an assessment, made for a week. It waits here until you look it over and approve it.
              </Tip>
            </>
          }
          count={packs.length}
          why="Waiting for you to look over and approve."
          aside={<Link href="/children/assessments">Every class&rsquo;s papers, week by week</Link>}
          label="Class papers"
        >
          {packs.length ? <PacksTable rows={packs} /> : <p className="note">Nothing waiting.</p>}
        </Section>
      )}
    </Screen>
  );
}
