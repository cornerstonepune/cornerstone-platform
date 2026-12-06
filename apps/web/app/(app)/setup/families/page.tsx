import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { StatusChip } from "@/components/status-chip";
import { BTN, FIELD } from "@/components/educator/materials-table";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { markDealtWith } from "./actions";
import { familyCounts, familyList, nextYear, openExceptions, type Exception, type FamilyLine, type Programme } from "./data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/setup/families";
const PAGE = 25;

const REASONS: Record<string, string> = {
  daycare_only: "Daycare only",
  top_grade: "Top grade",
  unknown_programme: "Programme not known",
  two_grades: "Two grades",
  no_campus: "No campus",
  name_matches_two: "Matches two children",
  not_in_file: "Not in the file",
  two_families: "Two families",
};
const GRADES: Record<string, string> = { G1: "Grade 1", G2: "Grade 2", G3: "Grade 3", G4: "Grade 4", G5: "Grade 5", PG: "Playgroup", N: "Nursery" };
const words = (p: Programme) => `${GRADES[p.grade] ?? p.grade} ${p.campus}`;
const TAG = { rule: "proposed", office: "set by office" } as Record<string, string>;
const full = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(" ") || "—";

// Families (SO-families, School-OS F1, ADR 0143): the office's one list of households. What needs the office comes first, then every family
// with its first parent, a masked phone, its children now and next year's programme. Office only: the group that sees Setup's names.
export default async function FamiliesPage({ searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Families" />;
  const q = await searchParams;
  const text = q.q?.trim() ?? "";
  const next = await nextYear();
  const [families, exceptions, counts] = await Promise.all([familyList(text, next?.id ?? null, me.email), openExceptions(), familyCounts(next?.id ?? null)]);
  const label = next?.label ?? "Next year";
  const byReason = [...Map.groupBy(exceptions, (e) => e.reason)].sort((a, b) => b[1].length - a[1].length);
  const parts = byReason.map(([r, rows]) => `${rows.length} ${REASONS[r] ?? r}`).join(", ");
  const page = Math.max(1, Number(q.fp) || 1);
  const here = (over: Record<string, string>) => {
    const u = new URLSearchParams({ ...(text ? { q: text } : {}), ...over });
    return u.size ? `${HERE}?${u}` : HERE;
  };

  const fix: Column<Exception>[] = [
    { key: "child", label: "Child", keep: true, value: (e) => `${full(e.first, e.last)}${e.row ? ` (row ${e.row})` : ""}` },
    {
      key: "family",
      label: "Family",
      value: (e) => e.family,
      cell: (e) => (e.familyId ? <Link href={`${HERE}/${e.familyId}`}>{e.family ?? "Open family"}</Link> : "—"),
    },
    { key: "why", label: "Why", status: true, value: (e) => REASONS[e.reason] ?? e.reason, cell: (e) => <StatusChip state="toCheck" words={REASONS[e.reason] ?? e.reason} /> },
    { key: "programme", label: "Programme text", value: (e) => e.programme },
    {
      key: "do",
      label: "What to do",
      keep: true,
      value: () => "Mark dealt with",
      cell: (e) => (
        <form action={markDealtWith} className="flex flex-wrap items-center gap-[var(--space-2)]">
          <input type="hidden" name="id" value={e.id} />
          <input type="hidden" name="q" value={text} />
          <input name="note" aria-label="Note" placeholder="Note" required className={FIELD} />
          <button className={BTN}>Mark dealt with</button>
        </form>
      ),
    },
  ];
  const all: Column<FamilyLine>[] = [
    {
      key: "family",
      label: "Family",
      keep: true,
      value: (f) => full(f.first, f.last),
      cell: (f) => (
        <>
          <Link href={`${HERE}/${f.id}`}>{full(f.first, f.last)}</Link>
          {f.relation ? <small> {f.relation}</small> : null}
        </>
      ),
    },
    { key: "phone", label: "Phone", keep: true, value: (f) => f.phone ?? "—" },
    {
      key: "now",
      label: "Children now",
      value: (f) => f.kids.map((k) => k.now).join(),
      cell: (f) => f.kids.map((k, i) => <div key={i}>{`${k.first ?? "—"} · ${k.now ? words(k.now) : "—"}`}</div>),
    },
    {
      key: "next",
      label: label,
      keep: true,
      value: (f) => f.kids.map((k) => k.next).join(),
      cell: (f) =>
        f.kids.map((k, i) => (
          <div key={i}>
            {k.next ? (
              <>
                {words(k.next)} <small>{TAG[k.next.setBy ?? ""] ?? "from the file"}</small>
              </>
            ) : (
              <StatusChip state="toCheck" words="to fix" />
            )}
          </div>
        )),
    },
  ];

  return (
    <Screen stage={`${families.length} families`} title="Families" purpose="Every family, and the children the office must place before next year.">
      {q.refused === "note" ? <Notice tone="terracotta" alert>A line is marked dealt with only with the office&apos;s note.</Notice> : null}
      <p className="mb-1">
        <strong>
          {exceptions.length
            ? `${exceptions.length} children need the office before next year is set: ${parts}.`
            : "Nothing to fix: every child has a family and next year's programme."}
        </strong>
      </p>
      <p className="mb-4 text-[length:var(--text-label)] text-[var(--ink-muted)]">
        {counts.families} families · {counts.children} children · {counts.siblings} families with brothers or sisters · {label} proposed for {counts.placed} of {counts.children}
      </p>
      <section aria-label="To fix first" className="mb-6">
        <h2 className="mb-2 text-body">To fix first</h2>
        {exceptions.length ? (
          <DataTable label="To fix first" columns={fix} rows={exceptions} rowKey={(e) => e.id} limit={exceptions.length} more={{ page: 1, href: () => HERE }} />
        ) : (
          <EmptyState>Nothing to fix: every child has a family and next year&apos;s programme.</EmptyState>
        )}
      </section>
      <section aria-label="All families">
        <h2 className="mb-2 text-body">All families</h2>
        <FilterBar action={HERE} filters={[]} search={{ name: "q", value: q.q, placeholder: "Find a parent or child" }} />
        {families.length ? (
          <DataTable label="All families" columns={all} rows={families} rowKey={(f) => f.id} limit={PAGE} more={{ page, href: (p: number) => here({ fp: String(p) }) }} />
        ) : (
          <p className="text-[length:var(--text-label)] text-[var(--ink-muted)] mt-2">No family matches.</p>
        )}
      </section>
    </Screen>
  );
}
