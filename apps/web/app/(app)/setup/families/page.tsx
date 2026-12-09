import { requireRight } from "@/lib/rights";
import { Screen } from "@/components/app-frame";
import { Avatar } from "@/components/avatar";
import { DataTable } from "@/components/data-table";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { Notice } from "@/components/parts";
import { ServiceChip } from "@/components/service-chip";
import { StatusChip } from "@/components/status-chip";
import { Icon } from "@/lib/icons";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { markDealtWith } from "./actions";
import { FamilyView, readFamily } from "./[id]/family-view";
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
  if (!(await requireRight("families"))) return <NotYours what="Families" right />;
  const q = await searchParams;
  const next = await nextYear();
  const [open, stats, families] = await Promise.all([openExceptions(), familyStats(next), familyList(q.q ?? "", next, me.email)]);
  const label = next?.label ?? "Next year";
  // a family opens beside the list (?open=family:<id>): its children corrected and its parents seen without leaving the page
  const opened = parseOpen(q.open);
  const shown = opened?.kind === "family" ? await readFamily(opened.id, me.email) : null;
  const keepQ = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ q: q.q, page: q.page, fix: q.fix, ...extra }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return p.size ? `${HERE}?${p}` : HERE;
  };
  const parts = [...Map.groupBy(open, (e) => e.reason)].sort((a, b) => b[1].length - a[1].length).map(([r, rows]) => `${rows.length} ${(REASON[r] ?? r).toLowerCase()}`);
  const takeaway = open.length
    ? `${open.length} children need the office before next year is set: ${parts.join(", ")}.`
    : !next || stats.placed === stats.children
      ? "Nothing to fix: every child has a family and next year's programme."
      : `Nothing on the list, but ${stats.children - stats.placed} children have no programme for ${label} yet.`;

  const fixColumns: Column<Exception>[] = [
    {
      key: "child", label: "Child", keep: true, value: (e) => person(e.first, e.last),
      cell: (e) => (
        <span className="flex items-center gap-[var(--space-2)]">
          <Avatar name={person(e.first, e.last)} />
          <span>
            {person(e.first, e.last)}
            {e.sourceRow ? <span className={`${MUTED} block`}>row {e.sourceRow} of the file</span> : null}
          </span>
        </span>
      ),
    },
    {
      key: "family",
      label: "Family",
      keep: true,
      value: (e) => e.familyName,
      cell: (e) => (e.familyId ? <Link href={keepQ({ open: `family:${e.familyId}` })} data-open-key={`family:${e.familyId}`}>{e.familyName ?? "Family"}</Link> : null),
    },
    {
      key: "why", width: "11rem", label: "Why", keep: true, value: (e) => REASON[e.reason] ?? e.reason,
      cell: (e) => (e.reason === "daycare_only" ? <ServiceChip service="daycare" label="Daycare only" /> : <StatusChip state="waiting" words={REASON[e.reason] ?? e.reason} />),
    },
    { key: "text", width: "10rem", label: "In the file", keep: true, value: (e) => e.programmeText, cell: (e) => <span className={MUTED}>{e.programmeText}</span> },
    {
      key: "act",
      width: "24rem",
      label: "What to do",
      keep: true,
      value: () => "Mark dealt with",
      cell: (e) => (
        <form action={markDealtWith} className="flex items-center gap-[var(--space-1)]">
          <input type="hidden" name="id" value={e.id} />
          <input type="hidden" name="q" value={q.q ?? ""} />
          <input name="note" aria-label="Note" required placeholder="The office's note" className="b-field min-w-0 flex-1" />
          <button type="submit" className="b-btn">
            <Icon name="done" size={16} />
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
        <span className="flex items-center gap-[var(--space-2)]">
          <Avatar name={person(f.first, f.last) || "Family"} />
          <span>
            <Link href={keepQ({ open: `family:${f.id}` })} data-open-key={`family:${f.id}`}>{person(f.first, f.last) || "Family"}</Link>
            {f.relation ? <span className={`${MUTED} block`}>{f.relation}</span> : null}
          </span>
        </span>
      ),
    },
    { key: "phone", width: "9rem", label: "Phone", keep: true, value: (f) => f.phone ?? "—" },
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
    <Screen
      stage="Families"
      title="Families"
      purpose="Who needs the office first, then every family."
      panel={
        shown && opened ? (
          <DetailPanel
            summary={{ title: "", stats: [] }}
            open={{
              key: `family:${opened.id}`,
              kind: "child",
              title: shown.family.heading,
              full: `${HERE}/${opened.id}`,
              closeHref: keepQ({}),
              lead: <FamilyView id={opened.id} family={shown.family} next={shown.next} />,
              tabs: [],
            }}
          />
        ) : undefined
      }
    >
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
          <DataTable label="To fix first" columns={fixColumns} rows={open} rowKey={(e) => e.id} counted limit={q.fix === "all" || q.q ? Math.max(1, open.length) : 5} more={{ by: (e) => REASON[e.reason] ?? e.reason, href: () => keepQ({ fix: "all" }) }} tone={() => "wait"} />
        ) : (
          <EmptyState>Nothing on the list.</EmptyState>
        )}
      </section>
      <section aria-label="All families">
        <h2 className="mb-2 text-body">All families</h2>
        <FilterBar action={HERE} filters={[]} search={{ name: "q", value: q.q, placeholder: "Find a parent or child" }} />
        {families.length ? (
          <DataTable label="All families" columns={familyColumns} rows={families} rowKey={(f) => f.id} selected={(f) => opened?.id === f.id} more={{ page: Number(q.page) || 1, href: (n: number) => keepQ({ page: n > 1 ? String(n) : undefined, open: undefined }) }} />
        ) : (
          <p className={`${MUTED} mt-2`}>Nobody matches this search.</p>
        )}
      </section>
    </Screen>
  );
}
