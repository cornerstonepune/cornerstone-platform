import Link from "@/components/link";
import { ActionLink } from "@/components/ui/action";
import { DataTable } from "@/components/data-table";
import { StatusChip, type State } from "@/components/status-chip";
import { GradeChip } from "@/components/grade-chip";
import type { Column } from "@/lib/ux-rules";
import { weekWords } from "@/lib/week";

export type ClassLine = {
  section: string;
  band: string;
  grade: string;
  children: number;
  proposed: number;
  approved: number;
  tooFew: number;
};
export type PackLine = {
  section: string;
  band?: string;
  grade?: string;
  week: string;
  kind: string;
  n: number;
};

export const classState = (c: ClassLine): State => (c.proposed > 0 ? "toApprove" : c.approved >= c.children ? "done" : "waiting");

// Each class's home assessments for the week, as a table (goals/uxn5-print-and-give.yaml): the same columns as every list.
// The class is one chip in its stage's colour (ADR 0213, GradeChip); every row is shown, no pages (rule 12).
export function ClassesTable({ rows }: { rows: ClassLine[] }) {
  const cols: Column<ClassLine>[] = [
    {
      key: "class",
      label: "Class",
      width: "12rem",
      value: (c) => `${c.grade} ${c.section}`,
      cell: (c) => <GradeChip grade={c.band} label={c.section} href={`/make/${encodeURIComponent(c.section)}`} />,
    },
    {
      key: "children",
      label: "Children",
      num: true,
      width: "6rem",
      value: (c) => c.children,
    },
    {
      key: "proposed",
      label: "Proposed",
      num: true,
      width: "6rem",
      value: (c) => c.proposed,
      cell: (c) => <span data-n="proposed">{c.proposed}</span>,
    },
    {
      key: "approved",
      label: "Approved",
      num: true,
      width: "6rem",
      value: (c) => c.approved,
      cell: (c) => <span data-n="approved">{c.approved}</span>,
    },
    // the rest of the class, so a zero above says why (goals/ux8b-papers-named.yaml)
    {
      key: "few",
      label: "Too little work",
      num: true,
      width: "8rem",
      value: (c) => c.tooFew,
      cell: (c) => <span data-n="too-few">{c.tooFew}</span>,
    },
    {
      key: "state",
      label: "Status",
      status: true,
      width: "11rem",
      value: (c) => classState(c),
      cell: (c) => <StatusChip state={classState(c)} words={classState(c) === "waiting" ? "too little work" : undefined} compact />,
    },
    {
      key: "open",
      label: "Next",
      width: "7rem",
      keep: true,
      value: (c) => c.section,
      cell: (c) => (
        <Link href={`/make/${encodeURIComponent(c.section)}`} className="btn secondary">
          Open
        </Link>
      ),
    },
  ];
  return <DataTable label="Home assessments this week" columns={cols} rows={rows} rowKey={(c) => c.section} limit={rows.length} wide />;
}

// The class papers (a practice or an assessment for a week) waiting for a person.
export function PacksTable({ rows }: { rows: PackLine[] }) {
  const cols: Column<PackLine>[] = [
    {
      key: "class",
      label: "Class",
      width: "12rem",
      value: (p) => p.section,
      cell: (p) => (p.band ? <GradeChip grade={p.band} label={p.section} /> : <span className="fact">{p.section}</span>),
    },
    {
      key: "week",
      label: "Week",
      width: "10rem",
      value: (p) => weekWords(p.week),
    },
    {
      key: "kind",
      label: "Kind",
      width: "10rem",
      value: (p) => (p.kind === "assessment" ? "class assessment" : p.kind === "evaluation" ? "evaluation" : "class practice"),
    },
    { key: "n", label: "Papers", num: true, width: "6rem", value: (p) => p.n },
    {
      key: "state",
      label: "Status",
      status: true,
      width: "10rem",
      value: () => "toApprove",
      cell: () => <StatusChip state="toApprove" />,
    },
    {
      key: "open",
      label: "Next",
      keep: true,
      value: (p) => p.section,
      cell: (p) => (
        <ActionLink kind="sign" small href={`/children/assessments?class=${encodeURIComponent(p.section)}&week=${encodeURIComponent(p.week)}&kind=${p.kind}`}>
          Look over and approve
        </ActionLink>
      ),
    },
  ];
  return (
    <DataTable
      label="Class papers waiting for approval"
      columns={cols}
      rows={rows}
      rowKey={(p) => `${p.section}|${p.week}|${p.kind}`}
      limit={rows.length}
      wide
    />
  );
}
