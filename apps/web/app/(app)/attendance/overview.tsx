// The Overview tab of /attendance (ADR 0190 item 6; design/wireframes/SO-attendance.html): one compact stat strip, then Classes (with a line of the last
// 8 weeks), By month each class (a toned grid), Children to watch (the reason a chip) and By weekday (bars). Every number is the engine's
// (`POST /attendance/overview`); this only lays them out. No table is paged and no row is tinted: the colour is on the percent cells and the
// chips. A child is named only on the page of Children to watch being drawn, through `pii.read_child` (logged). Built from the kit (docs/frontend/DESIGN.md §0).
import type { ReactNode } from "react";
import { Card } from "@/components/cards";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { ShareBar } from "@/components/share-bar";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import type { Column } from "@/lib/ux-rules";
import { ChildLink, ClassLink } from "./entity";
import { Pct, PctBlock, Trend } from "./pct";
import type { Register } from "./data";
import { childNames, say, WHY, type ChildRow, type ClassRow, type Overview, type Reason } from "./read";

const MONTH = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
const lastDay = (m: string) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
};
const ORDER: Reason[] = ["away_running", "under", "same_weekday", "late_often"];
const none = () => undefined; // no row is tinted: colour goes on the percent and the chip

type Watched = { child: ChildRow; why: Reason[]; words: string[] };

export async function OverviewTab({ ov, email, names, at, load, reg, prev }: { ov: Overview; reg: Map<string, Register>; prev: number | null; email: string; names: Map<string, string>; at: (to: Record<string, string | undefined>) => string; load?: ReactNode }) {
  const named = (r: { class_id: string }) => names.get(r.class_id) ?? "";
  const byChild = new Map(ov.children.map((c) => [`${c.child_id}/${c.class_id}`, c]));
  const reasons = new Map<string, { why: Reason[]; words: string[] }>();
  for (const w of [...ov.watch].sort((a, b) => ORDER.indexOf(a.reason) - ORDER.indexOf(b.reason))) {
    const key = `${w.child_id}/${w.class_id}`;
    const so = reasons.get(key) ?? { why: [], words: [] };
    reasons.set(key, { why: [...so.why, w.reason], words: [...so.words, WHY[w.reason](w.detail, ov.watch_pct)] });
  }
  const watched: Watched[] = [...reasons]
    .flatMap(([k, r]) => (byChild.get(k) ? [{ child: byChild.get(k)!, ...r }] : []))
    .sort((a, b) => (a.child.pct ?? 101) - (b.child.pct ?? 101));
  const who = await childNames(email, watched.map((w) => w.child.child_id));

  const withToday = ov.start <= ov.today && ov.today <= ov.end;
  const shown = ov.classes.filter((c) => c.pct !== null || reg.get(c.class_id)?.taken);
  const onRoll = ov.classes.filter((c) => reg.has(c.class_id));
  const sum = (k: "here" | "away" | "late" | "notTold") => onRoll.reduce((n, c) => n + (reg.get(c.class_id)?.[k] ?? 0), 0);
  const notTaken = onRoll.filter((c) => !reg.get(c.class_id)?.taken).length;
  const under = new Set(ov.watch.filter((w) => w.reason === "under").map((w) => w.child_id)).size;
  const marked = new Set(ov.children.filter((c) => c.pct !== null).map((c) => c.child_id)).size;
  const move = prev === null || ov.school_pct === null ? null : Math.round((ov.school_pct - prev) * 10) / 10;
  const stats = [
    { id: "school", line: "School, this term", value: say(ov.school_pct), icon: "class" as const, ...(move === null ? {} : { change: `${move > 0 ? "+" : move < 0 ? "-" : ""}${Math.abs(move)} pts` }) },
    ...(withToday
      ? [
          { id: "today", line: "Today: here · away · late", value: `${sum("here")} · ${sum("away")} · ${sum("late")}`, icon: "done" as const },
          { id: "not-told", n: sum("notTold"), line: "Away, and not told", icon: "absent" as const, tone: sum("notTold") ? ("act" as const) : undefined },
          { id: "not-taken", n: notTaken, value: ` of ${onRoll.length}`, line: "Registers not taken", icon: "register" as const, tone: notTaken ? ("wait" as const) : undefined },
        ]
      : []),
    { id: "under", n: under, value: ` of ${marked}`, line: `Children under ${ov.watch_pct}%`, icon: "child" as const, tone: under ? ("wait" as const) : undefined },
  ];

  const classCols: Column<ClassRow>[] = [
    { key: "class", label: "Class", keep: true, value: named, cell: (c) => <ClassLink id={c.class_id} name={named(c)} /> },
    ...(withToday
      ? ([
          {
            key: "reg",
            label: "Today's register",
            value: (c) => (reg.get(c.class_id)?.taken ? "taken" : "not taken"),
            cell: (c) => {
              const r = reg.get(c.class_id);
              return r ? <StatusChip state={r.taken ? "done" : "waiting"} words={r.taken ? `Taken${r.takenAt ? ` ${r.takenAt}` : ""}` : "Not taken"} compact /> : null;
            },
          },
          { key: "hal", label: "Here · away · late", num: true, value: (c) => { const r = reg.get(c.class_id); return r?.taken ? `${r.here} · ${r.away} · ${r.late}` : null; } },
          {
            key: "told",
            label: "Parents told",
            value: (c) => { const r = reg.get(c.class_id); return r?.taken ? (r.notTold ? `${r.notTold} not told` : "all told") : null; },
            cell: (c) => {
              const r = reg.get(c.class_id);
              if (!r?.taken) return null;
              return r.notTold ? <StatusChip state="needsHelp" words={`${r.notTold} not told`} compact /> : <span className="text-[var(--ink-muted)]">all told</span>;
            },
          },
        ] as Column<ClassRow>[])
      : []),
    { key: "term", label: "This term", num: true, lead: true, keep: true, value: (c) => say(c.pct), cell: (c) => <Pct p={c.pct} watch={ov.watch_pct} /> },
    { key: "weeks", label: "Last 8 weeks", value: (c) => (c.weeks.some((w) => w.pct !== null) ? "trend" : null), cell: (c) => <Trend values={c.weeks.map((w) => w.pct)} label={`${named(c)}, last 8 weeks`} /> },
  ];

  const months = [...new Set(shown.flatMap((c) => Object.keys(c.months)))].sort();
  const monthCols: Column<ClassRow>[] = [
    { key: "class", label: "Class", keep: true, value: named, cell: (c) => <ClassLink id={c.class_id} name={named(c)} /> },
    ...months.map<Column<ClassRow>>((m) => ({
      key: `m${m}`,
      label: MONTH(m),
      num: true,
      value: (c) => (c.months[m] == null ? null : say(c.months[m])),
      cell: (c) =>
        c.months[m] == null ? null : (
          <Link href={at({ tab: "children", class: c.class_id, from: `${m}-01`, to: lastDay(m) })}>
            <PctBlock p={c.months[m]!} watch={ov.watch_pct} />
          </Link>
        ),
    })),
  ];

  const watchCols: Column<Watched>[] = [
    { key: "child", label: "Child", keep: true, value: (w) => who.get(w.child.child_id), cell: (w) => <ChildLink id={w.child.child_id} name={who.get(w.child.child_id) ?? "A child"} /> },
    { key: "class", label: "Class", keep: true, value: (w) => names.get(w.child.class_id), cell: (w) => <ClassLink id={w.child.class_id} name={names.get(w.child.class_id) ?? ""} /> },
    { key: "term", label: "Term", num: true, value: (w) => say(w.child.pct), cell: (w) => <Pct p={w.child.pct} watch={ov.watch_pct} /> },
    {
      key: "why",
      label: "Why",
      keep: true,
      value: (w) => w.words.join("; "),
      cell: (w) => (
        <span className="inline-flex flex-wrap gap-[var(--space-1)]">
          {w.words.map((words, i) => (
            <StatusChip key={words} state={w.why[i] === "late_often" || w.why[i] === "same_weekday" ? "waiting" : "needsHelp"} words={words} compact />
          ))}
        </span>
      ),
    },
  ];
  const empty = (line: string) => <EmptyState action={load}>{line}</EmptyState>;
  const fill = (n: number) => Math.max(1, n);

  return (
    <>
      <StatTiles label="Attendance summary" stats={stats} />
      <section aria-label="Classes" className="grid gap-[var(--space-2)]">
        <h2>Classes</h2>
        <p className="text-[var(--ink-muted)]">Each class&apos;s percent of marked days present this term, and how its last eight weeks went.</p>
        {shown.length ? <DataTable label="Classes, attendance" columns={classCols} rows={shown} rowKey={(c) => c.class_id} limit={fill(shown.length)} more={{ page: 1, href: () => at({}) }} tone={none} /> : empty("No class has a mark in these days. Load the school's attendance report, or take a register.")}
      </section>
      <section aria-label="By month, each class" className="grid gap-[var(--space-2)]">
        <h2>By month, each class</h2>
        <p className="text-[var(--ink-muted)]">Percent present of marked days. Green from 90%, amber from {ov.watch_pct}%, red below. A cell opens that class&apos;s children for the month.</p>
        {months.length ? <DataTable label="By month, each class, % present" columns={monthCols} rows={shown} rowKey={(c) => c.class_id} limit={fill(shown.length)} more={{ page: 1, href: () => at({}) }} tone={none} /> : empty("No month to show yet. Load the school's attendance report.")}
      </section>
      <section aria-label="Children to watch" className="grid gap-[var(--space-2)]">
        <h2>Children to watch</h2>
        <p className="text-[var(--ink-muted)]">Under {ov.watch_pct}% this term, away three school days running, away on the same weekday, or often late.</p>
        {watched.length ? <DataTable label="Children to watch" columns={watchCols} rows={watched} rowKey={(w) => `${w.child.child_id}/${w.child.class_id}`} limit={fill(watched.length)} more={{ page: 1, href: () => at({}) }} tone={none} /> : <EmptyState>No child is under {ov.watch_pct}%, away three days running or often late.</EmptyState>}
      </section>
      <section aria-label="By weekday" className="grid gap-[var(--space-2)]">
        <h2>By weekday</h2>
        {ov.weekdays.length ? (
          <Card>
            <ul className="grid gap-[var(--space-2)]" aria-label="By weekday, whole school">
              {ov.weekdays.map((d) => (
                <li key={d.weekday} className="grid grid-cols-[calc(var(--space-7)*2)_1fr] items-center gap-[var(--space-2)]">
                  <span>{d.name}</span>
                  <ShareBar share={d.pct ?? 0} label={`${d.name}: ${say(d.pct)} present`}>
                    <Pct p={d.pct} watch={ov.watch_pct} />
                  </ShareBar>
                </li>
              ))}
            </ul>
          </Card>
        ) : (
          empty("No weekday to show yet. Load the school's attendance report.")
        )}
      </section>
    </>
  );
}
