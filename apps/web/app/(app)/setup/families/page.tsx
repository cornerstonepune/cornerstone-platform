import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { markDealtWith } from "./actions";
import { familyList, familyStats, nextYear, openExceptions, type Exception, type FamilyLine, type Kid } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/families";
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

const REASON: Record<string, string> = {
  daycare_only: "Daycare only",
  top_grade: "Top grade",
  unknown_programme: "Programme not known",
  two_grades: "Two grades",
  no_campus: "No campus",
  name_matches_two: "Matches two children",
  not_in_file: "Not in the file",
  two_families: "Two families",
};
// the grade's name comes from the `grade` table (data.ts), never written here
const words = (grade: string | null, campus: string | null) => [grade, campus].filter(Boolean).join(" ");
const person = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(" ");

// Families (docs/loop/notes/school-os.md §2, SO-families): who needs the office first, then every family. Office only: the 'everything' group.
export default async function FamiliesPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Families" />;
  const q = await searchParams;
  const next = await nextYear();
  const [open, stats, families] = await Promise.all([openExceptions(), familyStats(next), familyList(q.q ?? "", next, me.email)]);
  const label = next?.label ?? "Next year";
  const parts = [...Map.groupBy(open, (e) => e.reason)].sort((a, b) => b[1].length - a[1].length).map(([r, rows]) => `${rows.length} ${(REASON[r] ?? r).toLowerCase()}`);
  const takeaway = open.length
    ? `${open.length} children need the office before next year is set: ${parts.join(", ")}.`
    : !next || stats.placed === stats.children
      ? "Nothing to fix: every child has a family and next year's programme."
      : `Nothing on the list, but ${stats.children - stats.placed} children have no programme for ${label} yet.`;

  const fixColumns: Column<Exception>[] = [
    { key: "child", label: "Child", keep: true, value: (e) => person(e.first, e.last), cell: (e) => `${person(e.first, e.last)}${e.sourceRow ? ` (row ${e.sourceRow})` : ""}` },
    {
      key: "family",
      label: "Family",
      keep: true,
      value: (e) => e.familyName,
      cell: (e) => (e.familyId ? <Link href={`${HERE}/${e.familyId}`}>{e.familyName ?? "Family"}</Link> : null),
    },
    { key: "why", label: "Why", keep: true, value: (e) => REASON[e.reason] ?? e.reason, cell: (e) => <StatusChip state="toCheck" words={REASON[e.reason] ?? e.reason} /> },
    { key: "text", label: "Programme text", keep: true, value: (e) => e.programmeText },
    {
      key: "act",
      label: "What to do",
      keep: true,
      value: () => "Mark dealt with",
      cell: (e) => (
        <form action={markDealtWith} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={e.id} />
          <input type="hidden" name="q" value={q.q ?? ""} />
          <input name="note" aria-label="Note" required placeholder="Note" className="b-field" />
          <button type="submit" className="b-btn">
            Mark dealt with
          </button>
        </form>
      ),
    },
  ];

  const nextLine = (k: Kid, i: number) =>
    k.xg ? (
      <div key={i}>
        {words(k.xg, k.xc)} <StatusChip state={k.xs === "office" ? "approved" : "spot"} words={k.xs === "office" ? "set by office" : "proposed"} compact />
      </div>
    ) : (
      <div key={i}>
        <StatusChip state="toCheck" words="to fix" compact />
      </div>
    );
  const familyColumns: Column<FamilyLine>[] = [
    {
      key: "family",
      label: "Family",
      keep: true,
      value: (f) => person(f.first, f.last),
      cell: (f) => (
        <>
          <Link href={`${HERE}/${f.id}`}>{person(f.first, f.last) || "Family"}</Link>
          {f.relation ? <span className={MUTED}> {f.relation}</span> : null}
        </>
      ),
    },
    { key: "phone", label: "Phone", keep: true, value: (f) => f.phone ?? "—" },
    {
      key: "now",
      label: "Children now",
      keep: true,
      value: (f) => f.kids.map((k) => k.first).join(" "),
      cell: (f) => f.kids.map((k, i) => <div key={i}>{[k.first, words(k.ng, k.nc)].filter(Boolean).join(" · ")}</div>),
    },
    { key: "next", label: label, keep: true, value: (f) => f.kids.map((k) => k.xg).join(" "), cell: (f) => f.kids.map((k, i) => nextLine(k, i)) },
  ];

  return (
    <Screen stage="Families" title="Families" purpose="Who needs the office first, then every family.">
      {q.refused === "note" ? <Notice tone="terracotta" alert>A line is marked dealt with only with the office&rsquo;s note.</Notice> : null}
      <p className="mb-1">
        <strong>{takeaway}</strong>
      </p>
      <p className={`${MUTED} mb-4`}>
        {stats.families} families · {stats.children} children · {stats.siblings} families with brothers or sisters · {label} proposed for {stats.placed} of {stats.children}
      </p>
      <section aria-label="To fix first" className="mb-6">
        <h2 className="mb-2 text-body">To fix first</h2>
        {open.length ? (
          <DataTable label="To fix first" columns={fixColumns} rows={open} rowKey={(e) => e.id} limit={Math.max(1, open.length)} more={{ page: 1, href: () => HERE }} />
        ) : (
          <EmptyState>Nothing on the list.</EmptyState>
        )}
      </section>
      <section aria-label="All families">
        <h2 className="mb-2 text-body">All families</h2>
        <FilterBar action={HERE} filters={[]} search={{ name: "q", value: q.q, placeholder: "Find a parent or child" }} />
        {families.length ? (
          <DataTable label="All families" columns={familyColumns} rows={families} rowKey={(f) => f.id} limit={Math.max(1, families.length)} more={{ page: 1, href: () => HERE }} />
        ) : (
          <p className={`${MUTED} mt-2`}>Nobody matches this search.</p>
        )}
      </section>
    </Screen>
  );
}
