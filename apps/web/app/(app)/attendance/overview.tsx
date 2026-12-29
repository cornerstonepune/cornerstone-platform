// The Overview tab of /attendance (ADR 0190 item 6; design/wireframes/SO-attendance.html): one compact stat strip, then Classes (full width, the
// whole-school weekday percents on one line under it) and Children to watch: reason tags with counts that filter ONE full-width table (Nimish,
// 10 Dec: no stacked watch-lists; tags filter one table with every attendance column). Every number is the engine's
// (`POST /attendance/overview`); this only lays them out. No table is paged and no row is tinted: the colour is on the percent cells and the
// chips. A child is named only on the page of Children to watch being drawn, through `pii.read_child` (logged). Built from the kit (docs/frontend/DESIGN.md §0).
import type { ReactNode } from "react";
import { DataTable } from "@/components/data-table";
import { FilterBar } from "@/components/filter-bar";
import { showOnly } from "./children-tab";
import { EmptyState } from "@/components/empty-state";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { shortDate } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { ChildLink } from "./entity";
import { GradeChip } from "@/components/grade-chip";
import { classGrades, inSchoolOrder } from "@/lib/class-grades";
import { lookOf, Pct, Trend } from "./pct";
import type { Register } from "./data";
import { childNames, say, type ChildRow, type ClassRow, type Overview, type Reason } from "./read";

// three letters always ("Sep 26", never en-GB's "Sept 26"), so a month heading never wraps
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
// a reason as a short chip, so a child's reasons sit on one line ("Under 85%", "Away 16 days running", "Most Mondays", "Late 6 times")
const SHORT: Record<Reason, (detail: string, watchPct: number) => string> = {
  under: (_d, pct) => `Under ${pct}%`,
  away_running: (d) => `Away ${d} running`,
  same_weekday: (d) => `Most ${d}s`,
  late_often: (d) => `Late ${d}`,
};
const ORDER: Reason[] = ["away_running", "under", "same_weekday", "late_often"];
const none = () => undefined; // no row is tinted: colour goes on the percent and the chip

type Watched = { child: ChildRow; why: Reason[]; words: string[]; details: string[] };

export async function OverviewTab({ ov, email, names, at, load, reg, prev, why, open }: { why?: string; /** the school is open today (`school_open_on`, ADR 0330) */ open: boolean; ov: Overview; reg: Map<string, Register>; prev: number | null; email: string; names: Map<string, string>; at: (to: Record<string, string | undefined>) => string; load?: ReactNode }) {
  const named = (r: { class_id: string }) => names.get(r.class_id) ?? "";
  const byChild = new Map(ov.children.map((c) => [`${c.child_id}/${c.class_id}`, c]));
  const reasons = new Map<string, { why: Reason[]; words: string[]; details: string[] }>();
  for (const w of [...ov.watch].sort((a, b) => ORDER.indexOf(a.reason) - ORDER.indexOf(b.reason))) {
    const key = `${w.child_id}/${w.class_id}`;
    const so = reasons.get(key) ?? { why: [], words: [], details: [] };
    reasons.set(key, { why: [...so.why, w.reason], words: [...so.words, SHORT[w.reason](w.detail, ov.watch_pct)], details: [...so.details, w.detail] });
  }
  const watched: Watched[] = [...reasons]
    .flatMap(([k, r]) => (byChild.get(k) ? [{ child: byChild.get(k)!, ...r }] : []))
    .sort((a, b) => (a.child.pct ?? 101) - (b.child.pct ?? 101));
  // the reasons are filter tags with their counts over one table of children (Nimish, 10 Dec: no blocks dropped wherever there is room)
  const tags = new Map<string, { label: string; n: number; state: "late" | "wait" }>();
  for (const w of watched)
    new Set(w.why).forEach((r) => {
      const k = r;
      const t = tags.get(k) ?? { label: r === "same_weekday" ? "Away most of one weekday" : r === "under" ? `Under ${ov.watch_pct}%` : r === "away_running" ? "Away 3+ days running" : "Often late", n: 0, state: r === "under" || r === "away_running" ? "late" : "wait" };
      tags.set(k, { ...t, n: t.n + 1 });
    });
  const tagOrder = [...tags.keys()].sort((a, b) => ORDER.indexOf(a as Reason) - ORDER.indexOf(b as Reason));
  // one list at a time (live sweep, 10 Dec: two list tables on one view): the tags pick it. No tag: the classes; "Everyone to watch" or
  // a reason: the children to watch, that reason's only
  const picked = why && tags.has(why) ? why : undefined;
  const watching = why === "watch" || picked !== undefined;
  const listed = picked ? watched.filter((w) => w.why.includes(picked as Reason)) : watched;
  const [who, grades] = await Promise.all([childNames(email, watched.map((w) => w.child.child_id)), classGrades(ov.classes.map((c) => c.class_id))]);

  // on a closed day no register is waited for; one that was taken all the same is still shown
  const withToday = ov.start <= ov.today && ov.today <= ov.end && (open || [...reg.values()].some((r) => r.taken));
  const shown = await inSchoolOrder(ov.classes.filter((c) => c.pct !== null || reg.get(c.class_id)?.taken), (c) => c.class_id, named);
  const onRoll = ov.classes.filter((c) => reg.has(c.class_id));
  const sum = (k: "here" | "away" | "late" | "notTold") => onRoll.reduce((n, c) => n + (reg.get(c.class_id)?.[k] ?? 0), 0);
  const notTaken = onRoll.filter((c) => !reg.get(c.class_id)?.taken).length;
  const under = new Set(ov.watch.filter((w) => w.reason === "under").map((w) => w.child_id)).size;
  const marked = new Set(ov.children.filter((c) => c.pct !== null).map((c) => c.child_id)).size;
  // a child on a class's roll nobody has marked in these days has no percent, and is said rather than quietly left out of the "of"
  const unmarked = new Set(ov.children.map((c) => c.child_id)).size - marked;
  const move = prev === null || ov.school_pct === null ? null : Math.round((ov.school_pct - prev) * 10) / 10;
  const stats = [
    { id: "school", line: "School, this term", value: say(ov.school_pct), icon: "class" as const, ...(move === null ? {} : { change: `${move > 0 ? "+" : move < 0 ? "-" : ""}${Math.abs(move)} pts` }) },
    ...(withToday
      ? [
          // before the first register there is nobody to count: three zeros said nothing (page check 119)
          ...(notTaken < onRoll.length
            ? [
                { id: "today", line: "Today: here · away · late", value: `${sum("here")} · ${sum("away")} · ${sum("late")}`, icon: "done" as const },
                { id: "not-told", n: sum("notTold"), line: "Away, and not told", icon: "absent" as const, tone: sum("notTold") ? ("act" as const) : undefined },
              ]
            : []),
          { id: "not-taken", n: notTaken, value: ` of ${onRoll.length}`, line: "Registers not taken", icon: "register" as const, tone: notTaken ? ("wait" as const) : undefined },
        ]
      : []),
    { id: "under", n: under, value: ` of ${marked}`, line: `Children under ${ov.watch_pct}%${unmarked ? `, ${unmarked} not marked yet` : ""}`, icon: "child" as const, tone: under ? ("wait" as const) : undefined },
  ];

  const months = [...new Set(shown.flatMap((c) => Object.keys(c.months)))].sort();
  const classCols: Column<ClassRow>[] = [
    { key: "class", label: "Class", width: "10rem", keep: true, value: named, cell: (c) => <GradeChip grade={grades.get(c.class_id) ?? ""} label={named(c)} href={`/children/${c.class_id}`} /> },
    ...(withToday
      ? ([
          {
            key: "reg",
            label: "Today",
            width: "7.5rem",
            value: (c) => (reg.get(c.class_id)?.taken ? "taken" : "not taken"),
            cell: (c) => {
              const r = reg.get(c.class_id);
              return r ? <StatusChip state={r.taken ? "done" : "waiting"} words={r.taken ? `Taken${r.takenAt ? ` ${r.takenAt}` : ""}` : "Not taken"} compact /> : null;
            },
          },
          { key: "hal", label: "Here · away · late", width: "9.5rem", num: true, value: (c) => { const r = reg.get(c.class_id); return r?.taken ? `${r.here} · ${r.away} · ${r.late}` : null; } },
          {
            key: "told",
            label: "Parents told",
            width: "7rem",
            value: (c) => { const r = reg.get(c.class_id); return r?.taken ? (r.notTold ? `${r.notTold} not told` : "all told") : null; },
            cell: (c) => {
              const r = reg.get(c.class_id);
              if (!r?.taken) return null;
              return r.notTold ? <StatusChip state="needsHelp" words={`${r.notTold} not told`} compact /> : <span className="text-[var(--ink-muted)]">all told</span>;
            },
          },
        ] as Column<ClassRow>[])
      : []),
    { key: "term", label: "This term", width: "5.5rem", num: true, lead: true, keep: true, value: (c) => say(c.pct), cell: (c) => <Pct p={c.pct} watch={ov.watch_pct} /> },
    { key: "weeks", label: "Last 8 weeks", width: "7rem", value: (c) => (c.weeks.some((w) => w.pct !== null) ? "trend" : null), cell: (c) => <Trend values={c.weeks.map((w) => w.pct)} label={`${named(c)}, last 8 weeks`} /> },
    ...months.map<Column<ClassRow>>((m) => ({
      key: `m${m}`,
      label: MONTH(m),
      width: "4.5rem",
      num: true,
      value: (c) => (c.months[m] == null ? null : say(c.months[m])),
      // plain figures, not links (seventy month links on one screen, live sweep 10 Dec); the cell's own tone carries the colour, so the
      // figure is bare text on one line (a padded block inside the cell read as a second line)
      cell: (c) => (c.months[m] == null ? null : say(c.months[m]!).replace("%", "")),
      tone: (c) => (c.months[m] == null ? null : ({ ok: "ok", wait: "wait", late: "act" } as const)[lookOf(c.months[m]!, ov.watch_pct)]),
    })),
  ];

  const watchCols: Column<Watched>[] = [
    { key: "child", label: "Child", width: "12rem", keep: true, value: (w) => who.get(w.child.child_id), cell: (w) => <ChildLink id={w.child.child_id} name={who.get(w.child.child_id) ?? "A child"} /> },
    { key: "class", label: "Class", width: "9rem", keep: true, value: (w) => names.get(w.child.class_id), cell: (w) => <GradeChip grade={grades.get(w.child.class_id) ?? ""} label={names.get(w.child.class_id) ?? ""} href={`/children/${w.child.class_id}`} /> },
    { key: "term", label: "Term", width: "5rem", num: true, keep: true, value: (w) => say(w.child.pct), cell: (w) => <Pct p={w.child.pct} watch={ov.watch_pct} /> },
    { key: "present", label: "Present", width: "5.5rem", num: true, value: (w) => w.child.present },
    { key: "absent", label: "Away", width: "4.5rem", num: true, value: (w) => w.child.absent },
    { key: "leave", label: "Leave", width: "4.5rem", num: true, value: (w) => w.child.leave },
    { key: "late", label: "Late", width: "4rem", num: true, value: (w) => w.child.late },
    { key: "unmarked", label: "Unmarked", width: "6rem", num: true, value: (w) => w.child.unmarked },
    { key: "last", label: "Last away", width: "6rem", value: (w) => (w.child.last_away ? shortDate(w.child.last_away) : "—") },
    {
      key: "why",
      label: "Why",
      keep: true,
      value: (w) => w.words.join("; "),
      // the reasons as plain words, no chips: the tags above already carry the colour. Words may wrap (numbers and dates never do):
      // on one line the longest reasons ran the table 32 px past the screen on live (10 Dec).
      cell: (w) => w.words.join(" · "),
    },
  ];
  const empty = (line: string) => <EmptyState action={load}>{line}</EmptyState>;
  const fill = (n: number) => Math.max(1, n);

  return (
    <>
      <StatTiles label="Attendance summary" stats={stats} />
      <FilterBar
        action="/attendance"
        filters={[]}
        // a tag keeps the dates and the class she chose: it lists part of what the tiles above count, never another term
        keep={Object.fromEntries(new URLSearchParams(at({}).split("?")[1]))}
        segments={{
          name: "why",
          label: "What to list",
          value: watching ? (picked ?? "watch") : undefined,
          all: { value: "", label: "Classes", count: shown.length },
          options: [
            ...(watched.length ? [{ value: "watch", label: "Everyone to watch", count: watched.length }] : []),
            ...tagOrder.map((k) => ({ value: k, label: tags.get(k)!.label, count: tags.get(k)!.n, state: (tags.get(k)!.state === "late" ? "act" : "wait") as "act" | "wait" })),
          ],
        }}
      />
      {watching ? null : (
      <section aria-label="Classes" className="grid gap-[var(--space-2)]">
        <h2>Classes</h2>
        <p className="text-[var(--ink-muted)]">Percent present of marked days: this term, the last eight weeks, and each month. Green from 90%, amber from {ov.watch_pct}%, red below.</p>
        {ov.weekdays.length ? (
          <p aria-label="By weekday, whole school" className="flex flex-wrap items-baseline gap-x-[var(--space-3)] gap-y-[var(--space-1)]">
            <span className="text-[var(--ink-muted)]">By weekday, whole school:</span>
            {ov.weekdays.map((d) => (
              <span key={d.weekday} className="whitespace-nowrap">
                {d.name.slice(0, 3)} <Pct p={d.pct} watch={ov.watch_pct} />
              </span>
            ))}
          </p>
        ) : null}
        {shown.length ? <DataTable label="Classes, attendance" columns={classCols} rows={shown} rowKey={(c) => c.class_id} limit={fill(shown.length)} more={{ page: 1, href: () => at({}) }} tone={none} wide /> : empty("No class has a mark in these days. Load the school's attendance report, or take a register.")}
      </section>
      )}
      
      {watching ? (
      <section aria-label="Children to watch" className="grid gap-[var(--space-2)]">
        <h2>Children to watch</h2>
        <p className="text-[var(--ink-muted)]">Under {ov.watch_pct}% this term, away three school days running, away most of one weekday, or often late. Pick a reason to see only those children.</p>
        {watched.length ? (
          <>
            <DataTable label="Children to watch" columns={watchCols} rows={listed} rowKey={(w) => `${w.child.child_id}/${w.child.class_id}`} limit={fill(listed.length)} more={{ page: 1, href: () => at({}) }} tone={none} wide select={showOnly<Watched>("watch-pick", (w) => w.child.child_id, (w) => who.get(w.child.child_id) ?? "a child", "Show their days")} />
          </>
        ) : (
          <EmptyState>No child is under {ov.watch_pct}%, away three days running or often late.</EmptyState>
        )}
      </section>
      ) : null}
    </>
  );
}
