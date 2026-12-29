import { DAY_MONTH, dashed } from "@/lib/week";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { GradeChip } from "@/components/grade-chip";
import Link from "@/components/link";
import { Section } from "@/components/section";
import { SectionTabs } from "@/components/section-tabs";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { plansWent, type PlanWent } from "@/lib/loops";
import { grades as schoolGrades } from "@/lib/queries";
import { needRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";

// Curriculum › How lessons went (ADR 0274; Nimish, 21 Dec 2026: "efficacy of that activity ... because we are also having a curriculum
// team which designs these lesson plans"): every lesson plan educators have said something about, with how many said it went well, mixed
// or didn't work, and the newest words. A plan "needs a look" when two or more said it didn't work, or a third of what was said is "didn't
// work": those come first and the filter shows only them. Each plan opens its own page, where every word said about it is listed.
const HERE = "/setup/curriculum/feedback";
const DAY = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).replace(DAY_MONTH, dashed);

export default async function HowLessonsWent({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await needRight("curriculum");
  await requireStaff();
  const q = await searchParams;
  const [all, names] = await Promise.all([plansWent(), schoolGrades()]);
  const look = all.filter((r) => r.look);
  const show = q.show === "look" ? "look" : "all";
  const rows = show === "look" ? look : all;
  const href = (r: PlanWent) => (r.kind === "activity" ? `/setup/activities/${encodeURIComponent(r.code)}?open=feedback#feedback` : null);
  const columns: Column<PlanWent>[] = [
    {
      key: "plan",
      label: "Lesson plan",
      keep: true,
      value: (r) => r.name,
      cell: (r) => {
        const h = href(r);
        return (
          <span className="flex flex-wrap items-center gap-[var(--space-1)]">
            {h ? (
              <Link href={h} className="font-semibold" data-plan={r.code}>
                {r.name}
              </Link>
            ) : (
              <span className="font-semibold">{r.name}</span>
            )}
            {r.look ? <StatusChip state="doNow" words="Needs a look" compact /> : null}
          </span>
        );
      },
    },
    { key: "grade", label: "Grade", width: "6rem", value: (r) => r.grade, cell: (r) => <GradeChip grade={r.grade} label={names.name(r.grade)} /> },
    { key: "told", label: "Said", width: "5rem", num: true, keep: true, value: (r) => r.told },
    { key: "well", label: "Went well", width: "6.5rem", num: true, keep: true, value: (r) => r.well, tone: (r) => (r.well ? "ok" : null) },
    { key: "mixed", label: "Mixed", width: "5.5rem", num: true, keep: true, value: (r) => r.mixed, tone: (r) => (r.mixed ? "wait" : null) },
    { key: "not", label: "Didn't work", width: "7rem", num: true, keep: true, value: (r) => r.not, tone: (r) => (r.not ? "act" : null) },
    { key: "last", label: "Last said", width: "6rem", num: true, value: (r) => r.last_day, cell: (r) => <span className="whitespace-nowrap">{DAY(r.last_day)}</span> },
    { key: "words", label: "Newest words", line: true, value: (r) => r.last_words },
  ];
  return (
    <Screen
      stage=""
      title="How lessons went"
      purpose="What educators said after teaching each lesson plan. Plans that didn't work for several classes come first."
    >
      <SectionTabs
        part="lessons-went"
        label="Show"
        tabs={[
          { href: HERE, label: "Every plan", count: all.length },
          { href: `${HERE}?show=look`, label: "Needs a look", count: look.length },
        ]}
      />
      <Section title="Lesson plans" count={rows.length} why="Tap a plan to read every word said about it." label="Lesson plans">
        {rows.length ? (
          <DataTable label="How each lesson plan went" columns={columns} rows={rows} rowKey={(r) => r.key} limit={rows.length} tone={() => undefined} wide />
        ) : (
          <EmptyState>{show === "look" ? "No plan needs a look: nothing has been said not to work twice." : "Nothing said yet. After a lesson, the educator taps How did it go? on the lesson's page."}</EmptyState>
        )}
      </Section>
    </Screen>
  );
}
