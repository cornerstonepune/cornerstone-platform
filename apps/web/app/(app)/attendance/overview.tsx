// The Overview tab of /attendance (ADR 0190 item 6; design/wireframes/SO-attendance.html): one stat strip, then Classes, By month each class,
// Children to watch and By weekday. Every number is the engine's (`POST /attendance/overview`); this only lays them out. A child is named
// only on the page of Children to watch being drawn, through `pii.read_child` (logged). Built only from the kit (docs/frontend/DESIGN.md §0).
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip, type State } from "@/components/status-chip";
import type { Column } from "@/lib/ux-rules";
import { ChildLink, ClassLink } from "./entity";
import { childNames, say, WHY, type ChildRow, type ClassRow, type Overview, type Reason } from "./read";

const MONTH = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
const lastDay = (m: string) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
};
const ORDER: Reason[] = ["away_running", "under", "same_weekday", "late_often"];

type Watched = { child: ChildRow; why: string[] };

export async function OverviewTab({ ov, email, names, at, page }: { ov: Overview; email: string; names: Map<string, string>; at: (to: Record<string, string | undefined>) => string; page: number }) {
  const named = (r: { class_id: string }) => names.get(r.class_id) ?? "";
  const byChild = new Map(ov.children.map((c) => [`${c.child_id}/${c.class_id}`, c]));
  const reasons = new Map<string, string[]>();
  for (const w of [...ov.watch].sort((a, b) => ORDER.indexOf(a.reason) - ORDER.indexOf(b.reason))) {
    const key = `${w.child_id}/${w.class_id}`;
    reasons.set(key, [...(reasons.get(key) ?? []), WHY[w.reason](w.detail, ov.watch_pct)]);
  }
  const watched: Watched[] = [...reasons]
    .flatMap(([k, why]) => (byChild.get(k) ? [{ child: byChild.get(k)!, why }] : []))
    .sort((a, b) => (a.child.pct ?? 101) - (b.child.pct ?? 101));
  const slice = watched.slice((page - 1) * 10, page * 10);
  const who = await childNames(email, slice.map((w) => w.child.child_id));

  const withToday = ov.start <= ov.today && ov.today <= ov.end;
  const shown = ov.classes.filter((c) => c.pct !== null || c.today.taken);
  const taken = shown.filter((c) => c.today.taken);
  const sum = (k: "here" | "away" | "late") => shown.reduce((n, c) => n + c.today[k], 0);
  const under = new Set(ov.watch.filter((w) => w.reason === "under").map((w) => w.child_id)).size;
  const stats = [
    { id: "school", line: "School, this term", value: say(ov.school_pct) },
    ...(withToday
      ? [
          { id: "here", n: sum("here"), line: "here today" },
          { id: "away", n: sum("away"), line: "away today" },
          { id: "late", n: sum("late"), line: "late today" },
          { id: "not-taken", n: shown.length - taken.length, line: "registers not taken", tone: shown.length > taken.length ? ("wait" as const) : undefined },
        ]
      : []),
    { id: "under", n: under, line: `children under ${ov.watch_pct}%`, tone: under ? ("wait" as const) : undefined },
  ];

  const classCols: Column<ClassRow>[] = [
    { key: "class", label: "Class", keep: true, value: named, cell: (c) => <ClassLink id={c.class_id} name={named(c)} /> },
    ...(withToday
      ? ([
          { key: "reg", label: "Today's register", status: true, value: (c) => (c.today.taken ? "taken" : "not taken"), cell: (c) => <StatusChip state={c.today.taken ? "done" : "waiting"} words={c.today.taken ? "taken" : "not taken"} compact /> },
          { key: "here", label: "Here", num: true, value: (c) => (c.today.taken ? c.today.here : null) },
          { key: "away", label: "Away", num: true, value: (c) => (c.today.taken ? c.today.away : null) },
          { key: "late", label: "Late", num: true, value: (c) => (c.today.taken ? c.today.late : null) },
        ] as Column<ClassRow>[])
      : []),
    { key: "term", label: "This term", num: true, lead: true, keep: true, value: (c) => say(c.pct) },
    { key: "weeks", label: "Last 8 weeks", value: (c) => c.weeks.map((w) => say(w.pct)).join(" · ") },
  ];

  const months = [...new Set(shown.flatMap((c) => Object.keys(c.months)))].sort();
  const toneOf = (p: number): State => (p >= 90 ? "fine" : p >= ov.watch_pct ? "waiting" : "needsHelp");
  const monthCols: Column<ClassRow>[] = [
    { key: "class", label: "Class", keep: true, value: named, cell: (c) => <ClassLink id={c.class_id} name={named(c)} /> },
    ...months.map<Column<ClassRow>>((m) => ({
      key: `m${m}`,
      label: MONTH(m),
      status: true,
      value: (c) => (c.months[m] == null ? null : say(c.months[m])),
      cell: (c) =>
        c.months[m] == null ? null : (
          <Link href={at({ tab: "children", class: c.class_id, from: `${m}-01`, to: lastDay(m) })}>
            <StatusChip state={toneOf(c.months[m]!)} words={say(c.months[m])} compact />
          </Link>
        ),
    })),
  ];

  const watchCols: Column<Watched>[] = [
    { key: "child", label: "Child", keep: true, value: (w) => who.get(w.child.child_id), cell: (w) => <ChildLink id={w.child.child_id} name={who.get(w.child.child_id) ?? "A child"} /> },
    { key: "class", label: "Class", keep: true, value: (w) => names.get(w.child.class_id), cell: (w) => <ClassLink id={w.child.class_id} name={names.get(w.child.class_id) ?? ""} /> },
    { key: "term", label: "Term", num: true, value: (w) => say(w.child.pct) },
    { key: "why", label: "Why", keep: true, value: (w) => w.why.join("; ") },
  ];
  const dayCols: Column<Overview["weekdays"][number]>[] = [
    { key: "day", label: "Day", keep: true, value: (d) => d.name },
    { key: "pct", label: "Present", num: true, keep: true, value: (d) => say(d.pct) },
  ];

  return (
    <>
      <StatTiles label="Attendance summary" stats={stats} />
      <section aria-label="Classes" className="grid gap-[var(--space-2)]">
        <h2>Classes</h2>
        {shown.length ? <DataTable label="Classes, attendance" columns={classCols} rows={shown} rowKey={(c) => c.class_id} limit={shown.length} more={{ page: 1, href: () => at({}) }} /> : <EmptyState>No class has a mark in these days. Load the school&apos;s attendance report, or take a register.</EmptyState>}
      </section>
      <section aria-label="By month, each class" className="grid gap-[var(--space-2)]">
        <h2>By month, each class</h2>
        {months.length ? <DataTable label="By month, each class, % present" columns={monthCols} rows={shown} rowKey={(c) => c.class_id} limit={shown.length} more={{ page: 1, href: () => at({}) }} /> : <EmptyState>No month to show yet.</EmptyState>}
      </section>
      <section aria-label="Children to watch" className="grid gap-[var(--space-2)]">
        <h2>Children to watch</h2>
        {watched.length ? <DataTable label="Children to watch" columns={watchCols} rows={slice} rowKey={(w) => `${w.child.child_id}/${w.child.class_id}`} more={{ page, href: (to: number) => at({ wp: String(to) }), of: watched.length }} /> : <EmptyState>No child is under {ov.watch_pct}%, away three days running or often late.</EmptyState>}
      </section>
      <section aria-label="By weekday" className="grid gap-[var(--space-2)]">
        <h2>By weekday</h2>
        {ov.weekdays.length ? <DataTable label="By weekday, whole school" columns={dayCols} rows={ov.weekdays} rowKey={(d) => String(d.weekday)} more={{ page: 1, href: () => at({}) }} /> : <EmptyState>No weekday to show yet.</EmptyState>}
      </section>
    </>
  );
}
