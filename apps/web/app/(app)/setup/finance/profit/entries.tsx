import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { sql } from "@/lib/db";
import { rs } from "@/lib/money-format";
import { studentNo } from "@/lib/numbers";
import type { Column } from "@/lib/ux-rules";
import { BUSINESSES, DAY, type Business } from "../words";

export type Entry = {
  id: string; source: "charge" | "bill" | "claim" | "payslip" | "invoice" | "bank" | "journal"; what: string; business: Business; shared: boolean; amount: number; entity: string | null; who: string | null; no: number | null;
  family_id: string | null; detail: string | null; ref: string | null; day: string; whole: number; received: number | null; paid_on: string | null; paid_ref: string | null;
};
const PAGE = 50;

/** What is behind one figure of the profit and loss (ADR 0307): each fee, bill, claim or payslip counted in it, read by the same rule as the figure, so they agree. */
export async function entriesOf(head: string, from: string, to: string, entity: string | null): Promise<Entry[]> {
  const [{ g }] = await sql<{ g: Entry[] }[]>`select public.finance_entries_get(${`${from}-01`}::date, ${`${to}-01`}::date, ${entity}::uuid, ${head}) as g`;
  return g;
}
export const areFees = (rows: Entry[]) => rows.some((r) => r.source === "charge" || r.source === "invoice");

export function Entries({ head, rows, when, page, href }: { head: string; rows: Entry[]; when: string; page: number; href: (page: number) => string }) {
  const fees = areFees(rows);
  const papers = rows.some((r) => r.ref);
  const several = new Set(rows.map((r) => r.what)).size > 1;
  const cols: Column<Entry>[] = [
    { key: "day", label: "Date", width: "8rem", keep: true, value: (r) => r.day, cell: (r) => <span className="whitespace-nowrap">{DAY(r.day)}</span> },
    { key: "who", label: fees ? "Student" : "Who", keep: true, line: true, value: (r) => r.who ?? "", cell: (r) => (r.family_id ? <Link href={`/setup/families/${r.family_id}`}>{r.who || "Unnamed"}</Link> : r.who) },
    ...(fees ? [{ key: "no", label: "No.", width: "5rem", value: (r: Entry) => (r.no ? studentNo(r.no) : "") }] : []),
    ...(several || rows.some((r) => r.detail) ? [{ key: "detail", label: "What for", width: papers ? "13rem" : fees ? "12rem" : "17rem", keep: true, line: true, value: (r: Entry) => [several ? r.what.replace(/^Claims: /, "") : null, r.detail].filter(Boolean).join(" · ") }] : []), // nothing said on any: no column of dashes
    ...(fees || !papers ? [] : [{ key: "ref", label: "Bill or claim", width: "8rem", line: true, value: (r: Entry) => r.ref ?? "" }]),
    { key: "business", label: "Business", width: "7rem", value: (r) => BUSINESSES[r.business].name, cell: (r) => <>{BUSINESSES[r.business].name}{r.shared ? <span className="block">its share</span> : null}</> },
    ...(fees
      ? [
          { key: "whole", label: "Whole fee", width: "7rem", num: true, value: (r: Entry) => rs(r.whole) },
          { key: "received", label: "Received", width: "7rem", num: true, value: (r: Entry) => (r.received === null ? "" : rs(r.received)) },
        ]
      : [{ key: "paid", label: "Paid", width: "9rem", keep: true, line: true, value: (r: Entry) => r.paid_on ?? "", cell: (r: Entry) => (r.paid_on ? <>{DAY(r.paid_on)}{r.paid_ref ? <span className="block">{r.paid_ref}</span> : null}</> : <StatusChip state="waiting" words="not paid yet" compact />) }]),
    { key: "amount", label: "Counted here", width: "8rem", keep: true, num: true, lead: true, value: (r) => rs(r.amount) },
  ];
  return (
    <Section
      title={`Entries, ${when}`}
      count={rows.length}
      label="Entries"
      why={fees ? "A year's tuition is counted evenly over its months, so what is counted here is this period's part of the whole fee. Received is all the money that has come in against that fee." : undefined}
    >
      {rows.length ? <DataTable label={`Entries of ${head}`} columns={cols} rows={rows} rowKey={(r) => r.id} limit={PAGE} more={{ page, href }} wide /> : <EmptyState>Nothing is counted under {head} in {when}.</EmptyState>}
    </Section>
  );
}
