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
import { familyCounts, familyList, nextYear, openExceptions, type Exception, type FamilyLine } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/families";

const REASONS: Record<string, string> = {
  daycare_only: "Daycare only",
  top_grade: "Top grade",
  unknown_programme: "Programme not known",
  two_grades: "Two grades",
  no_campus: "No campus",
  name_matches_two: "Matches two children",
  not_in_file: "Not in the file",
};
const GRADES: Record<string, string> = { G1: "Grade 1", G2: "Grade 2", G3: "Grade 3", G4: "Grade 4", G5: "Grade 5", PG: "Playgroup", N: "Nursery" };
// a programme as "{grade code} {campus}": the grade in the school's words
const words = (p: string) => {
  const [code, ...campus] = p.split(" ");
  return [GRADES[code] ?? code, ...campus].join(" ");
};

// Families (SO-families, School-OS F1, ADR 0143): the office's list of households. The children the rule could not place come first,
// worst reason first in the takeaway; a line is marked dealt with only with a note. Phones are masked in the database.
export default async function FamiliesPage({ searchParams }: Props) {
  await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Families" />;
  const q = await searchParams;
  const next = await nextYear();
  const [fix, families, counts] = await Promise.all([openExceptions(), familyList(q.q, next?.id ?? null), familyCounts(next?.id ?? null)]);
  const byReason = [...Map.groupBy(fix, (e) => e.reason)].sort((a, b) => b[1].length - a[1].length);
  const parts = byReason.map(([r, rows]) => `${rows.length} ${(REASONS[r] ?? r).toLowerCase()}`).join(", ");
  const takeaway = fix.length ? `${fix.length} children need the office before next year is set: ${parts}.` : "Nothing to fix: every child has a family and next year's programme.";
  const page = (name: string) => Math.max(1, Number(q[name]) || 1);
  const href = (name: string) => (p: number) => {
    const u = new URLSearchParams(Object.entries({ q: q.q, fp: q.fp, ap: q.ap, [name]: String(p) }).filter((e): e is [string, string] => !!e[1]));
    return `${HERE}?${u}`;
  };
  const fixColumns: Column<Exception>[] = [
    { key: "child", label: "Child", keep: true, value: (e) => e.child, cell: (e) => `${e.child}${e.row ? ` (row ${e.row})` : ""}` },
    {
      key: "family",
      label: "Family",
      keep: true,
      value: (e) => e.family,
      cell: (e) => (e.familyId ? <Link href={`${HERE}/${e.familyId}`}>{e.family}</Link> : null),
    },
    { key: "why", label: "Why", keep: true, value: (e) => REASONS[e.reason] ?? e.reason, cell: (e) => <StatusChip state="fixThis" words={REASONS[e.reason] ?? e.reason} /> },
    { key: "programme", label: "Programme text", keep: true, value: (e) => e.programme },
    {
      key: "action",
      label: "What to do",
      keep: true,
      value: () => "Mark dealt with",
      cell: (e) => (
        <form action={markDealtWith} className="flex gap-2">
          <input type="hidden" name="id" value={e.id} />
          <input type="hidden" name="q" value={q.q ?? ""} />
          <input name="note" aria-label="Note" required />
          <button type="submit">Mark dealt with</button>
        </form>
      ),
    },
  ];
  const tag = (by: string | null) => (
    <StatusChip state={by === "office" ? "done" : "notYet"} words={by === "office" ? "set by office" : "proposed"} compact />
  );
  const columns: Column<FamilyLine>[] = [
    {
      key: "family",
      label: "Family",
      keep: true,
      value: (f) => `${f.first} ${f.last}`,
      cell: (f) => (
        <>
          <Link href={`${HERE}/${f.id}`}>{`${f.first} ${f.last}`.trim()}</Link> {f.relation}
        </>
      ),
    },
    { key: "phone", label: "Phone", keep: true, value: (f) => f.phone ?? "—" },
    {
      key: "now",
      label: "Children now",
      keep: true,
      value: (f) => f.children.map((c) => c.first).join(" "),
      cell: (f) => f.children.map((c, i) => <div key={i}>{c.now ? `${c.first} · ${words(c.now)}` : c.first}</div>),
    },
    {
      key: "next",
      label: next?.label ?? "Next year",
      keep: true,
      value: (f) => f.children.map((c) => c.next).join(" "),
      cell: (f) =>
        f.children.map((c, i) => (
          <div key={i}>{c.next ? <>{words(c.next)} {tag(c.nextBy)}</> : <StatusChip state="fixThis" words="to fix" compact />}</div>
        )),
    },
  ];
  return (
    <Screen stage="Setup" title="Families" purpose="Every family, and the children the office must place before next year.">
      {q.refused === "note" ? <Notice tone="terracotta" alert>A line is marked dealt with only with the office&apos;s note.</Notice> : null}
      <p>
        <strong>{takeaway}</strong>
      </p>
      <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">
        {counts.families} families · {counts.children} children · {counts.siblings} families with brothers or sisters
        {next ? ` · ${next.label} proposed for ${counts.placed} of ${counts.children}` : ""}
      </p>
      <section aria-label="To fix first" className="mt-4">
        <h2 className="mb-2 text-body">To fix first</h2>
        {fix.length ? (
          <DataTable label="To fix first" columns={fixColumns} rows={fix} rowKey={(e) => e.id} more={{ page: page("fp"), href: href("fp") }} />
        ) : (
          <EmptyState>Nothing to fix: every child has a family and next year&apos;s programme.</EmptyState>
        )}
      </section>
      <section aria-label="All families" className="mt-6">
        <h2 className="mb-2 text-body">All families</h2>
        <FilterBar action={HERE} filters={[]} search={{ name: "q", value: q.q, placeholder: "Find a parent or child" }} />
        {families.length ? (
          <DataTable label="All families" columns={columns} rows={families} rowKey={(f) => f.id} more={{ page: page("ap"), href: href("ap") }} />
        ) : (
          <p className="text-[length:var(--text-label)] text-[var(--ink-muted)] mt-2">No family matches.</p>
        )}
      </section>
    </Screen>
  );
}
