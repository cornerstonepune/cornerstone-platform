// The Children tab of /attendance (ADR 0190 item 7): one table, a row a child: class, percent of marked days, present, absent, leave, late,
// unmarked, last away; sortable, every row shown (no pages). The percent leaves unmarked days out; they are counted on their own. A child is named only on the page
// drawn (`pii.read_child`, logged).
import { dateWords } from "@/lib/week";
import { DataTable } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import type { ReactNode } from "react";
import type { Column } from "@/lib/ux-rules";
import { Pct } from "./pct";
import { ChildLink, ClassLink } from "./entity";
import { childNames, say, type ChildRow, type Overview } from "./read";

/** Ticks on a list of children that open the Children tab with only those children (a GET: the address carries their ids, never a name). */
export function showOnly<T>(form: string, id: (r: T) => string, label: (r: T) => string, words: string) {
  return {
    form,
    name: "only",
    value: id,
    label,
    noun: ["child", "children"] as [string, string],
    actions: (
      <>
        <input type="hidden" name="tab" value="children" />
        <Button type="submit" variant="outline" formAction="/attendance" formMethod="get">
          {words}
        </Button>
      </>
    ),
  };
}

const KEYS = ["pct", "present", "absent", "leave", "late", "unmarked"] as const;
type Key = (typeof KEYS)[number];
export const sortKey = (s: string | undefined): Key => (KEYS.includes(s as Key) ? (s as Key) : "pct");

export async function ChildrenTab({ ov, email, names, at, sort, desc, load, only }: { ov: Overview; email: string; names: Map<string, string>; at: (to: Record<string, string | undefined>) => string; sort: Key; desc: boolean; load?: ReactNode; only?: readonly string[] }) {
  const val = (c: ChildRow) => c[sort] ?? (desc ? -1 : 101);
  // "Show only these": the children ticked, alone, to read or print (the address carries their ids, never a name)
  const marked = ov.children.filter((c) => c.pct !== null && (!only?.length || only.includes(c.child_id)));
  const blank = ov.children.length - marked.length;
  const rows = [...marked].sort((a, b) => (desc ? val(b) - val(a) : val(a) - val(b)));
  const who = await childNames(email, rows.map((c) => c.child_id));
  const cols: Column<ChildRow>[] = [
    { key: "child", width: "9rem", label: "Child", keep: true, value: (c) => who.get(c.child_id), cell: (c) => <ChildLink id={c.child_id} name={who.get(c.child_id) ?? "A child"} /> },
    { key: "class", width: "9rem", label: "Class", keep: true, value: (c) => names.get(c.class_id), cell: (c) => <ClassLink id={c.class_id} name={names.get(c.class_id) ?? ""} /> },
    { key: "pct", width: "5.5rem", label: "Present", num: true, lead: true, sortable: true, keep: true, value: (c) => say(c.pct), cell: (c) => <Pct p={c.pct} watch={ov.watch_pct} /> },
    { key: "present", width: "6.5rem", label: "Days present", num: true, sortable: true, value: (c) => c.present },
    { key: "absent", width: "5rem", label: "Absent", num: true, sortable: true, value: (c) => c.absent },
    { key: "leave", width: "5rem", label: "Leave", num: true, sortable: true, value: (c) => c.leave },
    { key: "late", width: "4.5rem", label: "Late", num: true, sortable: true, value: (c) => c.late },
    { key: "unmarked", width: "7rem", label: "Unmarked", num: true, sortable: true, keep: true, value: (c) => c.unmarked, cell: (c) => <>{c.unmarked}<span className="sr-only"> unmarked</span></> },
    { key: "last", width: "8rem", label: "Last away", value: (c) => (c.last_away ? dateWords(c.last_away) : null) },
  ];
  // a heading row a class when several are shown, so a long list reads in sections (ADR 0213 P6)
  const classes = [...new Set(rows.map((c) => c.class_id))].sort((a, b) => (names.get(a) ?? "").localeCompare(names.get(b) ?? ""));
  const folds =
    classes.length > 1
      ? classes.map((id) => {
          const mine = rows.filter((c) => c.class_id === id);
          return { key: id, open: true, rows: mine, head: <h3 className="b-grp-h">{names.get(id) ?? "A class"} <span className="b-count">{mine.length}</span></h3> };
        })
      : undefined;
  return (
    <section aria-label="Children" className="grid gap-[var(--space-2)]">
      <h2>Children</h2>
      <p className="text-[var(--ink-muted)]">The percent is present days of the days marked. A day nobody marked is counted as unmarked, never as an absence.</p>
      {rows.length ? (
        <DataTable
          label="Children, attendance"
          columns={cols}
          rows={rows}
          limit={rows.length}
          tone={() => undefined}
          rowKey={(c) => `${c.child_id}/${c.class_id}`}
          sort={{ key: sort, dir: desc ? "descending" : "ascending", href: (k) => at({ sort: k, dir: k === sort && !desc ? "desc" : undefined, cp: undefined }) }}
          more={{ page: 1, href: () => at({}) }}
          folds={folds}
          wide
          select={showOnly<ChildRow>("attendance-pick", (c) => c.child_id, (c) => who.get(c.child_id) ?? "a child", "Show only these")}
        />
      ) : (
        <EmptyState action={load}>No child has a mark in these days. Load the school&apos;s attendance report, or take a register.</EmptyState>
      )}
      {only?.length ? <p><a href={at({})}>Show every child again</a></p> : null}
      {rows.length && blank ? <p className="text-[var(--ink-muted)]">{blank === 1 ? "1 child has" : `${blank} children have`} no marked day in these dates.</p> : null}
    </section>
  );
}
