import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { ActionButton } from "@/components/ui/action";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { MachineMark } from "@/components/origin";
import { SubjectTag } from "@/components/subject-tag";
import { subjectLook, subjectLooks } from "@/lib/subject-looks";
import { requireStaff } from "@/lib/auth";
import { toCheck, type Check } from "@/lib/curriculum-objectives";
import { isCoordinator } from "@/lib/timetable-ui";
import { confirmBatch } from "./actions";
import type { Column } from "@/lib/ux-rules";
import { needRight } from "@/lib/rights";

// Check this week (CP-64, Nimish 16 Nov 2026: the coordinators check the machine-made rows weekly): by grade and subject, what the machine made
// and a person has not yet looked at, counted from the tables themselves. A group opens the objectives behind it. One action per group, for a coordinator, confirms the batch: the rows' source goes
// machine to person and one approval row keeps the yes (the engine's `/curriculum/confirm`).
const LONG = 20;

export default async function CheckPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await needRight("curriculum");
  await requireStaff();
  const q = await searchParams;
  const [all, coordinator, looks] = await Promise.all([toCheck(), isCoordinator(), subjectLooks()]);
  // Grade tags with counts over the one table (Nimish, 10 Dec 2026: summaries are filter tags). A long list opens on its first grade,
  // so the page stays about two screens; a short one shows every row at once.
  const grades = [...new Set(all.map((r) => r.grade))];
  const long = all.length > LONG;
  const grade = q.grade && grades.includes(q.grade) ? q.grade : q.grade === "all" || !long ? "" : grades[0];
  const rows = grade ? all.filter((r) => r.grade === grade) : all;
  const sum = (rs: readonly Check[]) => rs.reduce((n, r) => n + r.total, 0);
  const some = (f: (r: Check) => number) => rows.some((r) => f(r) > 0);
  const columns: Column<Check>[] = [
    { key: "grade", label: "Grade", width: "5rem", value: (r) => r.grade },
    { key: "subject", label: "Subject", width: "11rem", value: (r) => r.subject, cell: (r) => (r.subjectCode ? <SubjectTag look={subjectLook(looks, r.subjectCode)} words={r.subject} /> : <span className="b-muted">{r.subject}</span>) },
    ...(some((r) => r.links) ? [{ key: "links", label: "Activity links", width: "8rem", num: true, value: (r: Check) => r.links }] : []),
    ...(some((r) => r.skills) ? [{ key: "skills", label: "Skill links", width: "7rem", num: true, value: (r: Check) => r.skills }] : []),
    ...(some((r) => r.statements) ? [{ key: "statements", label: "Framework links", width: "9rem", num: true, value: (r: Check) => r.statements }] : []),
    { key: "total", label: "To check", width: "6rem", num: true, value: (r) => r.total },
    ...(coordinator
      ? [
          {
            key: "confirm",
            label: "Confirm the batch",
            value: () => "Confirm",
            cell: (r: Check) => (
              <form action={confirmBatch} aria-label={`Confirm ${r.grade} ${r.subject}`}>
                <input type="hidden" name="grade" value={r.grade} />
                <input type="hidden" name="subject" value={r.subjectCode} />
                <ActionButton kind="check" small className="whitespace-nowrap" data-confirm={`${r.grade}~${r.subjectCode}`}>Confirm {r.total}</ActionButton>
              </form>
            ),
          },
        ]
      : []),
    {
      key: "open",
      label: "Look at them",
      value: () => "Objectives",
      tip: "An objective is one thing a child learns to do, written so an educator can see it in class. The machine drafts them; a person confirms them.",
      cell: (r) => (
        <span className="inline-flex items-center gap-2 whitespace-nowrap">
          <MachineMark />
          <Link href={`/setup/curriculum?${new URLSearchParams({ view: "appendix", part: "objectives", grade: r.grade, ...(r.subjectCode ? { subject: r.subjectCode } : {}), origin: "machine" })}`} data-check-open={`${r.grade}~${r.subjectCode}`}>
            Objectives
          </Link>
        </span>
      ),
    },
  ];
  return (
    <Screen
      stage=""
      title="Check this week"
      purpose="What the machine made and nobody has looked at yet, by grade and subject."
      action={<Link className="btn" href="/setup/curriculum?view=appendix&part=objectives&origin=machine">See every machine-made objective</Link>}
      next={{ href: "/setup/curriculum", label: "Curriculum" }}
    >
      {q.error ? <p role="alert" className="tt-error">{q.error}</p> : null}
      {q.confirmed !== undefined ? (
        <p role="status" className="tt-note" data-confirmed={q.confirmed}>
          {q.confirmed === "0" ? "Nothing was left to confirm in that batch." : `Confirmed: ${q.confirmed} row${q.confirmed === "1" ? "" : "s"} are a person's now.`}
        </p>
      ) : null}
      {long ? (
        <FilterBar
          action="/setup/curriculum/check"
          filters={[]}
          wrap
          segments={{
            name: "grade",
            label: "Grade",
            value: grade || "all",
            options: [...grades.map((g) => ({ value: g, label: g, count: sum(all.filter((r) => r.grade === g)) })), { value: "all", label: "Every grade", count: sum(all) }],
          }}
        />
      ) : null}
      {rows.length ? (
        <DataTable
          label="To check"
          columns={columns}
          rows={rows}
          rowKey={(r) => `${r.grade}~${r.subjectCode}`} limit={rows.length} more={{ page: 1, href: () => "#" }} extras={{ attrs: (r) => ({ "data-check": `${r.grade}~${r.subjectCode}`, "data-to-check": String(r.total) }) }} />
      ) : (
        <EmptyState>
          <span data-nothing-to-check>Nothing the machine made is waiting for a look.</span>
        </EmptyState>
      )}
    </Screen>
  );
}
