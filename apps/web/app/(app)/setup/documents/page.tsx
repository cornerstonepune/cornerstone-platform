import { DAY_MONTH, dashed } from "@/lib/week";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { Section } from "@/components/section";
import { requireStaff } from "@/lib/auth";
import { requireRight } from "@/lib/rights";
import { schoolZone } from "@/lib/school-clock";
import type { Column } from "@/lib/ux-rules";
import { CATEGORIES, documents, roleChoices, versionsOf, type Doc } from "./data";
import { AddDocument, DocumentDetails } from "./editors";

// Setup › Documents (ADR 0235): the school's documents in one table: fee structures, policies, forms. Every member of staff opens the
// ones they may (all staff, unless a document names roles); whoever keeps the documents (right `documents`) adds one, puts in a new file
// (the old stays as an earlier version), changes its words or who opens it, and takes it off the list. Category tags with counts filter
// the one table.
const SIZE = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const KIND = (mime: string) => (mime === "application/pdf" ? "PDF" : mime.startsWith("image/") ? "Picture" : mime.includes("sheet") || mime.includes("excel") ? "Excel" : mime.includes("presentation") ? "PowerPoint" : mime.includes("word") ? "Word" : "Text");
const fileHref = (version: string, save?: boolean) => `/setup/documents/file?v=${version}${save ? "&save=1" : ""}`;

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ category?: string; q?: string }> }) {
  await requireStaff();
  const asked = await searchParams;
  const [all, keeper, roles, zone] = await Promise.all([documents(), requireRight("documents"), roleChoices(), schoolZone()]);
  const DAY = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: zone }).replace(DAY_MONTH, dashed);
  const versions = await versionsOf(all.map((d) => d.id));
  const roleName = (c: string) => roles.find((r) => r.code === c)?.label ?? c;
  const seenBy = (d: Doc) => (d.see_roles.length ? d.see_roles.map(roleName).join(", ") : "All staff");

  const q = (asked.q ?? "").trim().toLowerCase();
  const inUse = [...new Set(all.map((d) => d.category))].sort();
  const category = asked.category && inUse.includes(asked.category) ? asked.category : "";
  const rows = all.filter((d) => (!category || d.category === category) && (!q || `${d.title} ${d.description ?? ""} ${d.file_name}`.toLowerCase().includes(q)));
  const categories = [...new Set([...CATEGORIES, ...inUse])];

  const cols: Column<Doc>[] = [
    {
      key: "title",
      label: "Document",
      keep: true,
      value: (d) => d.title,
      cell: (d) => (
        <span className="grid gap-[var(--space-1)]">
          <a href={fileHref(d.version_id)} target="_blank" rel="noopener" className="font-semibold" data-open-document={d.id}>
            {d.title}
          </a>
          {d.description ? <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{d.description}</span> : null}
        </span>
      ),
    },
    { key: "category", label: "Category", width: "7.5rem", keep: true, value: (d) => d.category },
    { key: "year", label: "Year", width: "6rem", value: (d) => d.academic_year, cell: (d) => <span className="whitespace-nowrap">{d.academic_year}</span> },
    { key: "file", label: "File", width: "7.25rem", value: (d) => `${KIND(d.mime)} · ${SIZE(d.size_bytes)}`, cell: (d) => <span className="whitespace-nowrap">{`${KIND(d.mime)} · ${SIZE(d.size_bytes)}`}</span> },
    { key: "version", label: "Version", width: "5rem", num: true, value: (d) => d.versions, cell: (d) => <span className="whitespace-nowrap">v{d.versions}</span> },
    { key: "updated", label: "Updated", width: "7rem", value: (d) => DAY(d.added_at), cell: (d) => <span className="whitespace-nowrap">{DAY(d.added_at)}</span> },
    { key: "by", label: "By", width: "7.5rem", value: (d) => d.added_by },
    { key: "who", label: "Who opens it", width: "9rem", keep: true, value: (d) => seenBy(d) },
    {
      key: "details",
      label: "",
      width: "8rem",
      keep: true,
      value: () => "",
      cell: (d) => <DocumentDetails doc={d} versions={(versions.get(d.id) ?? []).map((v) => ({ ...v, day: DAY(v.added_at), size: SIZE(v.size_bytes) }))} roles={roles} categories={categories} keeper={keeper} />,
    },
  ];

  return (
    <Screen
      stage=""
      title="Documents"
      purpose="The school's documents in one place: fee structures, policies, forms. Open one to read it; Details keeps its earlier versions."
      action={keeper ? <AddDocument roles={roles} categories={categories} /> : undefined}
    >
      <FilterBar
        action="/setup/documents"
        filters={[]}
        search={{ name: "q", value: asked.q, placeholder: "Search" }}
        segments={{ name: "category", label: "Category", all: { value: "", label: "All", count: all.length }, options: inUse.map((c) => ({ value: c, label: c, count: all.filter((d) => d.category === c).length })), value: category }}
      />
      <Section title="Documents" count={rows.length} why={keeper ? "New files keep the old ones as earlier versions. A document opens for all staff unless you choose roles." : "Open a document to read it, or save it from Details."} label="Documents">
        {rows.length ? (
          <DataTable label="School documents" columns={cols} rows={rows} rowKey={(d) => d.id} limit={rows.length} wide />
        ) : (
          <EmptyState action={keeper && !all.length ? <AddDocument roles={roles} categories={categories} /> : undefined}>
            {all.length ? "No document matches. Clear the search or choose All." : keeper ? "No documents yet. Add the first one: a fee structure, a policy or a form." : "No documents yet. The office adds them here."}
          </EmptyState>
        )}
      </Section>
    </Screen>
  );
}
