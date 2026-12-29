"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/link";
import { EntityLink } from "@/components/entity-link";
import { ActionButton } from "@/components/ui/action";
import { DataTable } from "@/components/data-table";
import { STATES, StatusChip } from "@/components/status-chip";
import { noteDay, quiet, type Counts, type Row } from "@/lib/children-view";
import type { Column } from "@/lib/ux-rules";

const countWords = (c: Counts) => `${c.secure} secure · ${c.practising} practising · ${c.unseen} not seen`;

/** Three segments, never a red one: secure, practising, not seen yet; their counts sum to the skills of the class. */
export function Bar({ c }: { c: Counts }) {
  const label = `${c.secure} ${STATES.secure.words}, ${c.practising} ${STATES.practising.words}, ${c.unseen} ${STATES.notSeenYet.words}`;
  return (
    <div className="b-sbar" role="img" aria-label={label} data-doing={`${c.secure}/${c.practising}/${c.unseen}`}>
      <i data-state="ok" style={{ "--n": c.secure } as React.CSSProperties} />
      <i data-state="wait" style={{ "--n": c.practising } as React.CSSProperties} />
      <i data-state="unseen" style={{ "--n": c.unseen } as React.CSSProperties} />
    </div>
  );
}

/** The bar is the way to what it sums up: the child's Learning view, in one press from the class (docs/ux/nav, child-skill). */
function Skills({ r }: { r: Row }) {
  return (
    <Link href={`/growth/${r.childId}?tab=papers`} aria-label={`Skills of ${r.name}: ${countWords(r.counts)}`} title={countWords(r.counts)} className="flex w-full items-center py-[var(--space-2)] max-md:min-h-[var(--tap)]">
      {/* a phone's card lays its cells out in a line, where the bar shrank to nothing: it takes the cell's width */}
      <div className="grow">
        <Bar c={r.counts} />
      </div>
    </Link>
  );
}

/** One line a child (ADR 0320): who they are, where they are today, what they need, when someone last wrote about them. A click on the name
 *  opens the child's page; a click on the bar, the note or the report opens that part of it. A column nobody in view has is not drawn. */
function columns(showClass: boolean, today: string, days: number, reports: boolean): Column<Row>[] {
  return [
    {
      key: "who", label: "Child", keep: true, value: (r) => r.name,
      cell: (r) => <span className="inline-flex items-baseline gap-[var(--space-2)]"><span className="b-num min-w-[2ch] flex-none whitespace-nowrap text-right text-[var(--ink-faint)]" title="Sr. No.">{r.roll}</span><strong><EntityLink kind="child" id={r.childId}>{r.name}</EntityLink></strong></span>,
    },
    ...(showClass ? [{ key: "class", label: "Class", keep: true, width: "8rem", value: (r: Row) => r.section } satisfies Column<Row>] : []),
    { key: "today", label: "Today", status: true, width: "7rem", value: (r) => r.today, cell: (r) => (r.today ? <StatusChip state={r.today === "here" ? "right" : "absent"} words={r.today === "here" ? "Here" : "Away"} compact /> : null) },
    { key: "help", label: "To work on", value: (r) => r.helpOn, cell: (r) => (r.helpOn ? <span>{r.helpOn}</span> : null) },
    { key: "doing", label: "Skills", width: "10rem", tip: "Secure: right on the skill again and again. Practising: right sometimes. Not seen: no answer or note on it yet.", value: (r) => (r.counts.secure + r.counts.practising ? countWords(r.counts) : null), cell: (r) => <Skills r={r} /> },
    {
      key: "note", label: "Last note", width: "8rem", value: (r) => r.lastNote ?? (r.lastNote === null ? "none yet" : null),
      cell: (r) => (r.lastNote === undefined ? null : <Link href={`/growth/${r.childId}?tab=notes`} className={`whitespace-nowrap ${r.lastNote === null ? "text-[var(--ink-muted)]" : quiet(r, today, days) ? "text-[var(--state-wait)]" : ""}`}>{noteDay(r.lastNote, today)}</Link>),
    },
    { key: "waiting", label: "Notes to confirm", num: true, width: "9rem", value: (r) => r.waiting || null, cell: (r) => r.waiting || null, tone: (r) => (r.waiting ? "wait" : null) },
    { key: "away", label: "Days away", num: true, width: "6.5rem", tip: "Days marked away in the last 7 school days.", value: (r) => r.away, cell: (r) => r.away },
    {
      key: "report", label: "Parent report", status: true, width: "9rem", value: (r) => r.report?.words ?? null,
      cell: (r) => {
        if (!r.report) return null;
        const chip = <StatusChip state={r.report.done ? "approved" : r.report.waits ? "toApprove" : "notYet"} words={r.report.words} compact />;
        return reports ? <Link href={`/growth/${r.childId}/parent`} className="no-underline">{chip}</Link> : chip;
      },
    },
  ];
}

/** Every child asked for, in one table (no pages, no groups: the tags over it cut it). Ticked children of one class go to the maker as one
 *  paper for them ("Make a paper for them"); children of two classes are refused in words. `reports`: the person may open parent reports. */
export function ChildrenTable({ rows, showClass, today, days, reports }: { rows: readonly Row[]; showClass: boolean; today: string; days: number; reports: boolean }) {
  const router = useRouter();
  const [refused, setRefused] = useState(false);
  const make = (data: FormData) => {
    const picked = data.getAll("child").map(String);
    const chosen = rows.filter((r) => picked.includes(r.childId));
    const classes = [...new Set(chosen.map((r) => r.section))];
    if (classes.length !== 1) return setRefused(true);
    setRefused(false);
    const q = new URLSearchParams({ make: "each", class: classes[0], picked: "1", of: classes[0], kind: "assessment", way: "each" });
    for (const r of chosen) q.append("c", r.childId);
    router.push(`/children/assessments?${q}`);
  };
  const select = {
    form: "children-pick",
    name: "child",
    value: (r: Row) => r.childId,
    label: (r: Row) => `${r.roll} ${r.name}`,
    noun: ["child", "children"] as [string, string],
    action: make,
    actions: (
      <>
        <ActionButton kind="make" small>Make a paper for them</ActionButton>
        {refused ? <span className="b-muted text-[length:var(--text-label)]" role="status">Choose children of one class: a paper is made for one class.</span> : null}
      </>
    ),
  };
  return <DataTable<Row> label="Children" columns={columns(showClass, today, days, reports)} rows={rows} rowKey={(r) => r.childId} extras={{ attrs: (r) => ({ "data-child": r.childId }) }} select={select} wide />;
}
