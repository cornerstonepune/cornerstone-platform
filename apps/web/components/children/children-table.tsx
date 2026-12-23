"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/link";
import { ActionButton } from "@/components/ui/action";
import { DataTable } from "@/components/data-table";
import { ICON_SIZE, Icon } from "@/lib/icons";
import { STATES, StatusChip } from "@/components/status-chip";
import { lastSeenWords, noted, stripWords, type Counts, type Row } from "@/lib/children-view";
import type { Column } from "@/lib/ux-rules";
import { PeekChip } from "./peek";
import { PRACTISING, SECURE, UNSEEN } from "@/lib/looks";

/** The wireframe's state of a group by how they are doing, which tints its heading and the name pills in it. */
const GROUP_STATE: Record<string, "ok" | "wait" | "unseen"> = { [SECURE]: "ok", [PRACTISING]: "wait", [UNSEEN]: "unseen" };

export type Section = { key: string; words: string; total: number; rows: Row[] };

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
    <Link href={`/growth/${r.childId}?tab=papers`} aria-label={`Skills of ${r.name}: ${countWords(r.counts)}`} className="flex w-full items-center py-[var(--space-2)] max-md:min-h-[var(--tap)]">
      {/* a phone's card lays its cells out in a line, where the bar shrank to nothing: it takes the cell's width */}
      <div className="grow">
        <Bar c={r.counts} />
      </div>
    </Link>
  );
}

/** Notes waiting on a child: a count to confirm or "none". Where the person has no count of their own (a class they do not hold, or
 *  the engine did not answer) the cell is empty, and the column goes when no row has one: a placeholder is not shown. */
function Waiting({ n }: { n: number | null }) {
  if (n === null) return null;
  return n > 0 ? <StatusChip state="toConfirm" words={`${n} to confirm`} compact /> : <span className="b-muted text-[length:var(--text-label)]">none</span>;
}

/** The last school days as small cells: a noted absence is a grey cell with its icon and a word beside the strip; a day with no
 *  confirmed lesson is blank, and never reads "present". */
export function Strip({ r }: { r: Row }) {
  const n = noted(r.strip);
  // nothing noted is one quiet word, not a row of empty boxes; the days appear only when there is an absence to place
  if (n === 0) return <span className="b-muted text-label" aria-label={stripWords(r.strip)}>none</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="b-days max-md:hidden" role="img" aria-label={stripWords(r.strip)} data-days={r.strip.map((d) => d.cell).join(",")}>
        {r.strip.map((d) => (
          <i key={d.date} data-state={d.cell === "absent" ? "quiet" : undefined}>
            {d.cell === "absent" ? <Icon name="absent" size={ICON_SIZE.table} /> : null}
          </i>
        ))}
      </span>
      <StatusChip state="absent" words={`${n} noted`} compact />
    </span>
  );
}

function columns(showClass: boolean, today: string): Column<Row>[] {
  const name = (r: Row) => ({ childId: r.childId, classId: r.classId, roll: r.roll, name: r.name, section: r.section, counts: r.counts });
  return [
    { key: "who", label: "Sr. No. and name", keep: true, width: "12rem", value: (r) => `${r.roll} ${r.name}`, cell: (r) => <PeekChip child={name(r)} /> },
    ...(showClass ? [{ key: "class", label: "Class", keep: true, width: "5rem", value: (r: Row) => r.section } satisfies Column<Row>] : []),
    { key: "doing", label: "Skills", keep: true, width: "9rem", tip: "Secure: right on the skill again and again. Practising: right sometimes. Not seen: no answer or note on it yet.", value: (r) => countWords(r.counts), cell: (r) => <Skills r={r} /> },
    // one fact a column (Nimish, 7 Dec): the bar's three counts, each a number under its own heading
    { key: "green", label: "Secure", keep: true, num: true, width: "5rem", value: (r) => r.counts.secure, tone: (r) => (r.counts.secure ? "ok" : null) },
    { key: "amber", label: "Practising", keep: true, num: true, width: "6rem", value: (r) => r.counts.practising, tone: (r) => (r.counts.practising ? "wait" : null) },
    { key: "unseen", label: "Not seen", keep: true, num: true, width: "5.5rem", value: (r) => r.counts.unseen },
    { key: "help", label: "Needs help on", width: "8.5rem", value: (r) => r.helpOn, cell: (r) => (r.helpOn ? <span>{r.helpOn}</span> : null) },
    { key: "waiting", label: "Notes waiting", status: true, width: "8rem", value: (r) => r.waiting, cell: (r) => <Waiting n={r.waiting} /> },
    // last seen and absences noted both come from the attendance rows, and sit side by side so they are read as one
    { key: "seen", label: "Last seen", keep: true, width: "6.5rem", value: (r) => lastSeenWords(r.lastSeen, today) },
    // the strip is seven 28 px days and a chip: a fixed width, or an equal share of the free width cuts it (14 Nov 2026)
    { key: "absences", label: "Absences", keep: true, status: true, width: "19.5rem", value: (r) => noted(r.strip), cell: (r) => <Strip r={r} /> },
  ];
}

/** A class's header counts, in whole numbers and words: answers waiting for a person and parent reports waiting, each only when there is one. No score, no rank. */
export function ClassCountsLine({ section, counts, reportsHref }: { section?: string; counts: { answers: number; reports: number }; reportsHref?: string }) {
  if (!counts.answers && !counts.reports) return null;
  const n = (c: number, one: string, many: string) => `${c} ${c === 1 ? one : many} waiting`;
  const reports = <StatusChip state="waiting" words={n(counts.reports, "parent report", "parent reports")} />;
  return (
    <div className="flex flex-wrap items-center gap-[var(--space-2)]" data-class-counts={section ?? ""}>
      {section ? <strong className="text-[length:var(--text-label)]">{section}</strong> : null}
      {counts.answers ? <Link href="/children/assessments?status=check" className="inline-flex min-h-[var(--tap)] items-center no-underline"><StatusChip state="toCheck" words={n(counts.answers, "answer", "answers")} /></Link> : null}
      {counts.reports ? reportsHref ? <Link href={reportsHref} className="inline-flex min-h-[var(--tap)] items-center no-underline">{reports}</Link> : reports : null}
    </div>
  );
}

/** The page's rows in one grid (ADR 0213): when grouped, each group is a heading row with its count inside the table, so the columns
 *  line up and one tick bar acts on children of any group. Every row shows: no pages (Nimish, 7 Dec). Ticked children of one class
 *  go to the maker as one paper for them ("Make a paper for them"); children of two classes are refused in words. */
export function ChildrenTable({ sections, grouped, searched, showClass, today }: { sections: readonly Section[]; grouped: boolean; searched?: boolean; showClass: boolean; today: string }) {
  const cols = columns(showClass, today);
  const router = useRouter();
  const [refused, setRefused] = useState(false);
  const rows = sections.flatMap((s) => s.rows);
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
  // a search shows just the children it found, without group rows; otherwise each group has its heading row
  const folds = grouped && !searched
    ? sections.filter((s) => s.rows.length).map((s) => ({
        key: s.key,
        open: true,
        rows: s.rows,
        head: (
          <h3 className="b-grp-h" data-group={s.key} data-state={GROUP_STATE[s.key]}>
            {s.words} <span className="b-count" data-count={s.key}>{s.total}</span>
          </h3>
        ),
      }))
    : undefined;
  return (
    <div data-block="ChildrenGroups">
      <DataTable<Row> label="Children" columns={cols} rows={rows} folds={folds} rowKey={(r) => r.childId} extras={{ attrs: (r) => ({ "data-child": r.childId }) }} more={{ page: 1, href: () => "" }} limit={rows.length} select={select} wide />
    </div>
  );
}
