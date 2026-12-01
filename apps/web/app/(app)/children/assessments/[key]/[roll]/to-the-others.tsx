"use client";
import { useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import { Fold } from "@/components/fold";
import { StatusChip } from "@/components/status-chip";
import { TABLE_ROW_LIMIT, type Column } from "@/lib/ux-rules";
import { applyToOthers } from "./actions";
import { many, type Row } from "./others";

/** The other copies of one paper for all, each that can take the change ticked and free to untick, those that cannot listed off with why
 *  (ADR 0131). `take` is the line over the table; `notNow` closes the question and changes nobody. */
export function ToTheOthers({ rows, take, hidden, notNow }: { rows: Row[]; take: string; hidden: ReactNode; notNow: string }) {
  const can = rows.filter((r) => r.can);
  const [on, setOn] = useState<ReadonlySet<string>>(new Set(can.map((r) => r.qr)));
  const turn = (qr: string, yes: boolean) => {
    const next = new Set(on);
    if (yes) next.add(qr);
    else next.delete(qr);
    setOn(next);
  };
  const ticked = can.filter((r) => on.has(r.qr));
  const again = ticked.filter((r) => r.approved).length;
  const columns: Column<Row>[] = [
    {
      key: "child",
      label: "Child",
      width: "6.5rem",
      value: (r) => r.name,
      cell: (r) => (
        <label className="inline-flex min-h-[var(--tap)] min-w-[var(--tap)] cursor-pointer items-center gap-[var(--space-1)]">
          <input type="checkbox" name="qrs" value={r.qr} checked={on.has(r.qr)} disabled={!r.can} onChange={(e) => turn(r.qr, e.target.checked)} className="size-[var(--space-3)] shrink-0 accent-[var(--action)]" />
          {r.name}
        </label>
      ),
    },
    { key: "roll", label: "Sr. No.", num: true, width: "3rem", keep: true, value: (r) => r.roll },
    { key: "now", label: "Copy now", width: "12.5rem", value: (r) => r.now[1], cell: (r) => <StatusChip state={r.now[0]} words={r.now[1]} wrap /> },
    {
      key: "after",
      label: "After",
      width: "9.5rem",
      value: () => "after",
      cell: (r) => (on.has(r.qr) ? <StatusChip state="toApprove" words="waits for approval" /> : <StatusChip state="notDone" words="not changed" />),
    },
    {
      key: "note",
      label: "Note",
      width: "9.5rem",
      value: (r) => r.note || r.given || (r.approved ? "approved" : ""),
      cell: (r) => (
        <>
          {r.note || (r.can && r.approved ? (on.has(r.qr) ? "Approved: will wait for approval again." : "Stays approved.") : "")}
          {r.given ? <span className="block"><StatusChip state="waiting" words={r.given} wrap /></span> : null}
        </>
      ),
    },
  ];
  const parts = Array.from({ length: Math.ceil(rows.length / TABLE_ROW_LIMIT) }, (_, i) => rows.slice(i * TABLE_ROW_LIMIT, (i + 1) * TABLE_ROW_LIMIT));
  const table = (part: Row[], i: number) => (
    <DataTable
      dense
      label={`The other copies of this paper${i ? `, from ${i * TABLE_ROW_LIMIT + 1}` : ""}`}
      columns={columns}
      rows={part}
      rowKey={(r) => r.qr}
      more={{ page: 1, href: () => notNow }}
      extras={{ attrs: (r) => ({ "data-copy": r.qr, className: r.can ? "has-[:checked]:!bg-[var(--highlight)] has-[:checked]:[&>td]:!bg-[var(--highlight)]" : "text-[var(--ink-muted)]" }) }}
    />
  );
  return (
    <form action={applyToOthers} className="grid grid-cols-[minmax(0,1fr)] gap-[var(--space-2)]">
      {hidden}
      <p data-takeaway=""><b>{can.length && !ticked.length ? `0 of ${can.length} ${can.length === 1 ? "copy" : "copies"} that can take it ${can.length === 1 ? "is" : "are"} ticked.` : take}</b></p>
      {parts.map((part, i) =>
        i === 0 ? (
          <div key={i}>{table(part, i)}</div>
        ) : (
          <Fold key={i} summary={<>{many(part.length, "more child", "more children")}, {part.filter((r) => on.has(r.qr)).length} ticked <span className="btn secondary [details[open]>summary_&]:!hidden">Show them</span></>}>
            {table(part, i)}
          </Fold>
        ),
      )}
      {can.length ? (
        <>
          <p aria-live="polite" data-cost="">
            {ticked.length
              ? `Each child ticked gets a new copy with its own code.${again ? ` ${again} of them ${again === 1 ? "is" : "are"} approved and will wait for approval again.` : ""}`
              : "No child is ticked. Tick at least one, or choose Not now."}
          </p>
          <div className="flex flex-wrap gap-[var(--space-1)]">
            <Apply n={ticked.length} />
            <Link href={notNow} className="btn secondary max-[700px]:w-full" data-not-now="">Not now</Link>
          </div>
        </>
      ) : (
        <div><Link href={notNow} className="btn secondary max-[700px]:w-full" data-not-now="">Close</Link></div>
      )}
    </form>
  );
}

function Apply({ n }: { n: number }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn max-[700px]:w-full" data-apply-others="" data-ux="action" disabled={!n || pending} aria-busy={pending}>
      {pending ? "Changing the copies…" : `Apply to ${many(n, "child", "children")}`}
    </button>
  );
}
