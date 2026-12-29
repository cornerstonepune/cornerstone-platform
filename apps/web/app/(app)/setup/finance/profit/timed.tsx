import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { MiniLine } from "@/components/mini-line";
import { Section } from "@/components/section";
import { rs } from "@/lib/money-format";
import type { Column } from "@/lib/ux-rules";
import { sayMonths, type Period } from "../period";
import { yearOf } from "../words";
import type { OverTime, Timed } from "./over-time";

const NOT_KNOWN = <span className="text-[var(--ink-faint)]">Not known yet</span>;
/** Where a line's own page is: a cost's is in Money out, income's in Profit and loss. One page a head, whichever table it was pressed in. */
export const headHref = (r: { head?: string; cost: boolean }, month: string, span: string, entity: string | null) =>
  `/setup/finance/${r.cost ? "out" : "profit"}?head=${encodeURIComponent(r.head ?? "")}&month=${month}${span === "month" ? "" : `&span=${span}`}${entity ? `&entity=${entity}` : ""}`;

type Named = Pick<Timed, "what" | "under" | "total">;
/** A step of a statement: its name, and in small what has come off by then. */
export const TotalName = ({ r }: { r: Named }) => (
  <>
    <strong>{r.what}</strong>
    {r.under ? <span className="block text-label font-normal text-[var(--ink-faint)]">{r.under}</span> : null}
  </>
);
/** The rows that add up the ones above them stand under a firmer line, so the statement's steps are seen before they are read. */
export const totals = { attrs: (r: Named): Record<string, string> => (r.total ? { "data-total": "" } : {}) };

/** A period beside the one before it, a line a head (ADR 0322): what it was, what it is, how far it moved, its part of the whole, and its months since April. */
export function TimedTable({ label, rows, p, entity, whole, share, known = { now: true, was: true }, paid = { now: true, was: true } }: {
  label: string; rows: Timed[]; p: Period; entity: string | null;
  /** What a line's share is of, and the words over that column. */ whole?: number; share?: string;
  /** A step after costs is "Not known yet" while no cost is entered. */ known?: OverTime["known"];
  /** It is not set beside another period while a month's salaries are missing (over-time.ts). */ paid?: OverTime["paid"];
}) {
  const blind = (r: Timed, k: "now" | "was") => (r.total ? !known[k] && r.id !== "income" : !!r.unknown?.[k] && !r[k]);
  const step = (r: Timed) => r.total && r.id !== "income"; // what is left, or what was spent: it needs every cost
  const fair = (r: Timed) => !step(r) || (paid.now && paid.was);
  const inRs = (n: number) => rs(Math.round(n)); // a statement is read in whole rupees; the entries behind it keep their paise
  const change = (r: Timed) => (Math.abs(r.now - r.was) < 2 ? 0 : r.now - r.was); // a year split over its months leaves a rupee here and there
  // coloured only when it moved by a tenth or more: good news green, bad news red
  const tone = (r: Timed) => (r.was && Math.abs(change(r)) >= Math.abs(r.was) / 10 ? ((change(r) > 0) === r.cost ? "text-[var(--state-late)]" : "text-[var(--state-ok)]") : "text-[var(--ink-muted)]");
  const bold = (r: Timed, words: React.ReactNode) => (r.total ? <strong>{words}</strong> : words);
  const cols: Column<Timed>[] = [
    { key: "what", label: "What", width: "19rem", keep: true, line: true, value: (r) => r.what, cell: (r) => (r.head ? <Link href={headHref(r, p.month, p.span, entity)}>{r.what}</Link> : <TotalName r={r} />) },
    { key: "was", label: sayMonths(...p.was), width: "11rem", num: true, value: (r) => inRs(r.was), cell: (r) => (blind(r, "was") ? NOT_KNOWN : bold(r, inRs(r.was))) },
    { key: "now", label: sayMonths(p.from, p.to), width: "11rem", keep: true, num: true, value: (r) => inRs(r.now), cell: (r) => (blind(r, "now") ? NOT_KNOWN : bold(r, inRs(r.now))) },
    { key: "change", label: "Change", width: "9rem", keep: true, num: true, value: (r) => inRs(change(r)), cell: (r) => (blind(r, "now") || blind(r, "was") || !fair(r) ? "" : <span className={tone(r)}>{change(r) ? `${change(r) > 0 ? "+" : ""}${inRs(change(r))}` : "Same"}</span>) },
    ...(whole && share ? [{ key: "share", label: share, width: "8rem", num: true, value: (r: Timed) => (blind(r, "now") || !r.now || (step(r) && !r.cost && !paid.now) ? "" : `${r.now < 0 ? "−" : ""}${Math.abs(Math.round((r.now / whole) * 1000) / 10)}%`) }] : []),
    { key: "trend", label: "Since April", width: "8rem", keep: true, num: true, value: () => "", cell: (r) => (blind(r, "now") ? null : <MiniLine values={r.trend} label={`${r.what}, month by month, ${sayMonths(yearOf(p.from), p.to)}: ${r.trend.map(inRs).join(", ")}`} />) },
  ];
  return <DataTable label={label} columns={cols} rows={rows} rowKey={(r) => r.id} limit={rows.length} extras={totals} wide />;
}

/** What was bought to keep or will be paid back: money that went out and is no cost of the months. */
export function Kept({ g, p, entity }: { g: OverTime; p: Period; entity: string | null }) {
  const kept = g.kept.filter((r) => r.now || r.was);
  return kept.length ? (
    <Section title="Bought to keep, or to be paid back" label="Not a cost" why="Furniture, computers and equipment are owned, so they are not a cost of the month they were bought in. Money advanced to staff comes back.">
      <TimedTable label="Bought to keep, or to be paid back" rows={kept} p={p} entity={entity} />
    </Section>
  ) : null;
}
