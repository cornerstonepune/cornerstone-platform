import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import { StatusChip } from "@/components/status-chip";
import { SubjectTag } from "@/components/subject-tag";
import { assessmentHref } from "@/lib/assessment-ui";
import type { WentRow } from "@/lib/queries-upload";
import type { Looks } from "@/lib/subject-looks";
import { subjectLook } from "@/lib/subject-looks";
import type { Column } from "@/lib/ux-rules";
import { ActionLink } from "@/components/ui/action";

// Pages filed (ADR 0184; "Where each page went" until 16 Dec 2026): this week's files, a row for each file and assessment its papers belong to, how its pages were placed
// (the QR, the code printed in words, a person), and what waits. A child is named by first name (16 Dec 2026); another class's papers are counted, never named.
// a long name on one line: cut at a word, whole in its tip
const short = (t: string) => (t.length > 26 ? `${t.slice(0, Math.max(t.lastIndexOf(" ", 24), 14))}…` : t);

export function WhereItWent({ rows, looks, subjects, page = 1, href }: { rows: WentRow[]; looks: Looks; subjects: Map<string, string>; page?: number; href: (page: number) => string }) {
  const columns: Column<WentRow>[] = [
    {
      key: "assessment",
      label: "Assessment",
      value: (r) => r.assessment?.name ?? r.kind,
      cell: (r) =>
        r.kind === "assessment" ? (
          <span className="whitespace-nowrap" title={r.assessment?.name}>
            {r.assessment?.subject ? <SubjectTag look={subjectLook(looks, r.assessment.subject)} words={subjects.get(r.assessment.subject) ?? r.assessment.subject} /> : null}{" "}
            <strong>{short(r.assessment?.name ?? "An assessment not on your list")}</strong>
          </span>
        ) : (
          <span className="text-ink-soft">{r.kind === "another" ? "Another class's papers" : r.kind === "aside" ? "Set aside: not a paper page" : `Not read: ${r.why}`}</span>
        ),
    },
    { key: "class", label: "Class", width: "6rem", value: (r) => r.classes.join(", ") },
    {
      key: "children",
      label: "Children",
      width: "16rem",
      value: (r) => r.names.join(", "),
      // first names, the Sr. No. in the tip; a long list is cut after four
      cell: (r) =>
        r.names.length ? (
          <span className="whitespace-nowrap" title={r.names.map((n, i) => `${n || "?"} (Sr. No. ${r.rolls[i]})`).join(", ")}>
            {r.names.slice(0, 4).map((n, i) => n || `Sr. No. ${r.rolls[i]}`).join(", ")}
            {r.names.length > 4 ? ` +${r.names.length - 4} more` : ""}
          </span>
        ) : null,
    },
    { key: "from", label: "From", width: "12rem", value: (r) => r.file, cell: (r) => <span className="whitespace-nowrap" title={r.file}>{short(r.file)}</span> },
    { key: "papers", label: "Papers", num: true, width: "5rem", value: (r) => r.papers },
    { key: "pages", label: "Pages", num: true, width: "5rem", value: (r) => r.pages },
    {
      key: "how",
      label: "Found by",
      width: "13rem",
      tip: "How each page found its child: the code printed on it was read, or an educator named the child.",
      value: (r) => r.qr + r.printed + r.byYou,
      cell: (r) => [r.qr + r.printed ? `its code ${r.qr + r.printed}` : "", r.byYou ? `named by you ${r.byYou}` : ""].filter(Boolean).join(" · "),
    },
    {
      key: "state",
      label: "Status",
      status: true,
      width: "10rem",
      value: (r) => (r.kind === "assessment" ? (r.toCheck ? "toCheck" : "done") : r.kind === "another" || r.kind === "aside" ? "quiet" : "unreadable"),
      cell: (r) =>
        r.kind === "assessment" ? (
          r.toCheck ? <StatusChip state="toCheck" words={`${r.toCheck} to check`} /> : <StatusChip state="done" words="read" />
        ) : r.kind === "another" ? (
          <span className="text-ink-soft">read for that class</span>
        ) : (
          <span className="text-ink-soft">{r.kind === "aside" ? "set aside" : "not read"}</span>
        ),
    },
    {
      key: "go",
      label: "",
      width: "6rem",
      keep: true,
      value: (r) => r.id,
      cell: (r) =>
        r.kind === "assessment" && r.assessment ? (
          r.toCheck ? (
            <ActionLink kind="check" small href={`${assessmentHref(r.assessment.key)}?go=check`}>Check</ActionLink>
          ) : (
            <Link href={assessmentHref(r.assessment.key)} className="btn secondary">Open</Link>
          )
        ) : null,
    },
  ];
  return (
    <section aria-label="Pages filed" className="grid min-w-0 gap-[var(--space-2)]">
      <h2>Pages filed this week</h2>
      {rows.length === 0 ? <p className="text-ink-soft">No file this week yet.</p> : null}
      {rows.length ? <DataTable label="Pages by assessment" columns={columns} rows={rows} rowKey={(r) => r.id} tone={() => null} more={{ page, href }} /> : null}
    </section>
  );
}
