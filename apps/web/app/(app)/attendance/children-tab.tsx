// The Children tab of /attendance (ADR 0190 item 7): one table, a row a child: class, percent of marked days, present, absent, leave, late,
// unmarked, last away; sortable, paged. The percent leaves unmarked days out; they are counted on their own. A child is named only on the page
// drawn (`pii.read_child`, logged).
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import type { Column } from "@/lib/ux-rules";
import { ChildLink, ClassLink } from "./entity";
import { childNames, say, type ChildRow, type Overview } from "./read";

const KEYS = ["pct", "present", "absent", "leave", "late", "unmarked"] as const;
type Key = (typeof KEYS)[number];
export const sortKey = (s: string | undefined): Key => (KEYS.includes(s as Key) ? (s as Key) : "pct");

export async function ChildrenTab({ ov, email, names, at, page, sort, desc }: { ov: Overview; email: string; names: Map<string, string>; at: (to: Record<string, string | undefined>) => string; page: number; sort: Key; desc: boolean }) {
  const val = (c: ChildRow) => c[sort] ?? (desc ? -1 : 101);
  const rows = [...ov.children].sort((a, b) => (desc ? val(b) - val(a) : val(a) - val(b)));
  const slice = rows.slice((page - 1) * 10, page * 10);
  const who = await childNames(email, slice.map((c) => c.child_id));
  const cols: Column<ChildRow>[] = [
    { key: "child", label: "Child", keep: true, value: (c) => who.get(c.child_id), cell: (c) => <ChildLink id={c.child_id} name={who.get(c.child_id) ?? "A child"} /> },
    { key: "class", label: "Class", keep: true, value: (c) => names.get(c.class_id), cell: (c) => <ClassLink id={c.class_id} name={names.get(c.class_id) ?? ""} /> },
    { key: "pct", label: "Present", num: true, lead: true, sortable: true, keep: true, value: (c) => say(c.pct) },
    { key: "present", label: "Days present", num: true, sortable: true, value: (c) => c.present },
    { key: "absent", label: "Absent", num: true, sortable: true, value: (c) => c.absent },
    { key: "leave", label: "Leave", num: true, sortable: true, value: (c) => c.leave },
    { key: "late", label: "Late", num: true, sortable: true, value: (c) => c.late },
    { key: "unmarked", label: "Unmarked", num: true, sortable: true, keep: true, value: (c) => `${c.unmarked} unmarked` },
    { key: "last", label: "Last away", value: (c) => c.last_away },
  ];
  return (
    <section aria-label="Children" className="grid gap-[var(--space-2)]">
      <h2>Children</h2>
      <p>The percent is present days of the days marked. A day nobody marked is counted as unmarked, never as an absence.</p>
      {rows.length ? (
        <DataTable
          label="Children, attendance"
          columns={cols}
          rows={slice}
          rowKey={(c) => `${c.child_id}/${c.class_id}`}
          sort={{ key: sort, dir: desc ? "descending" : "ascending", href: (k) => at({ sort: k, dir: k === sort && !desc ? "desc" : undefined, cp: undefined }) }}
          more={{ page, href: (to: number) => at({ cp: String(to) }), of: rows.length }}
        />
      ) : (
        <EmptyState>No child is on a class roll in these days.</EmptyState>
      )}
    </section>
  );
}
