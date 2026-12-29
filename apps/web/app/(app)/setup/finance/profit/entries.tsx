import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { Section } from "@/components/section";
import { StatTiles } from "@/components/stat-tile";
import { StatusChip } from "@/components/status-chip";
import { sql } from "@/lib/db";
import { rs } from "@/lib/money-format";
import { studentNo } from "@/lib/numbers";
import type { Column } from "@/lib/ux-rules";
import { BUSINESSES, DAY, type Business } from "../words";

type Entry = {
  id: string; source: "charge" | "bill" | "claim" | "payslip" | "invoice" | "bank" | "journal"; what: string; business: Business; shared: boolean; amount: number; entity: string | null; who: string | null; no: number | null;
  family_id: string | null; detail: string | null; ref: string | null; day: string; whole: number; received: number | null; paid_on: string | null; paid_ref: string | null;
};
const PAGE = 50;

/** What is behind one figure of the profit and loss (ADR 0307): each fee, bill, claim or payslip counted in it. Read by the same rule as the figure, so they agree. */
export async function Entries({ head, from, to, entity, when, back, page, href }: { head: string; from: string; to: string; entity: string | null; when: string; back: string; page: number; href: (page: number) => string }) {
  const [{ g: rows }] = await sql<{ g: Entry[] }[]>`select public.finance_entries_get(${`${from}-01`}::date, ${`${to}-01`}::date, ${entity}::uuid, ${head}) as g`;
  const fees = rows.some((r) => r.source === "charge" || r.source === "invoice");
  const several = new Set(rows.map((r) => r.what)).size > 1;
  const total = rows.reduce((t, r) => t + r.amount, 0);
  const unpaid = rows.filter((r) => !r.paid_on).length;
  const cols: Column<Entry>[] = [
    { key: "day", label: "Date", width: "8rem", keep: true, value: (r) => r.day, cell: (r) => <span className="whitespace-nowrap">{DAY(r.day)}</span> },
    { key: "who", label: fees ? "Student" : "Who", keep: true, line: true, value: (r) => r.who ?? "", cell: (r) => (r.family_id ? <Link href={`/fees/${r.family_id}`}>{r.who || "Unnamed"}</Link> : r.who) },
    ...(fees ? [{ key: "no", label: "No.", width: "6rem", value: (r: Entry) => (r.no ? studentNo(r.no) : "") }] : []),
    { key: "detail", label: "What for", width: "16rem", keep: true, line: true, value: (r) => [several ? r.what.replace(/^Claims: /, "") : null, r.detail].filter(Boolean).join(" · ") },
    ...(fees ? [] : [{ key: "ref", label: "Bill or claim", width: "11rem", line: true, value: (r: Entry) => r.ref ?? "" }]),
    { key: "business", label: "Business", width: "9rem", value: (r) => BUSINESSES[r.business].name, cell: (r) => <>{BUSINESSES[r.business].name}{r.shared ? <span className="block">its share</span> : null}</> },
    ...(fees
      ? [
          { key: "whole", label: "Whole fee", width: "8rem", num: true, value: (r: Entry) => rs(r.whole) },
          { key: "received", label: "Received", width: "8rem", num: true, value: (r: Entry) => (r.received === null ? "" : rs(r.received)) },
        ]
      : [{ key: "paid", label: "Paid", width: "11rem", keep: true, line: true, value: (r: Entry) => r.paid_on ?? "", cell: (r: Entry) => (r.paid_on ? <>{DAY(r.paid_on)}{r.paid_ref ? <span className="block">{r.paid_ref}</span> : null}</> : <StatusChip state="waiting" words="not paid yet" compact />) }]),
    { key: "amount", label: "Counted here", width: "9rem", keep: true, num: true, lead: true, value: (r) => rs(r.amount) },
  ];
  return (
    <>
      <StatTiles
        label={head}
        stats={[
          { id: "total", line: `${head}, ${when}`, value: rs(total), icon: "money", tone: "quiet" },
          ...(fees ? [] : [{ id: "unpaid", line: "Not paid yet", value: String(unpaid), icon: "to-confirm" as const, tone: unpaid ? ("wait" as const) : ("quiet" as const) }]),
        ]}
      />
      <Section
        title={head}
        count={rows.length}
        label="Entries"
        why={fees ? "A year's tuition is counted evenly over its months, so what is counted here is this period's part of the whole fee. Received is all the money that has come in against that fee." : undefined}
        aside={<Link href={back}>The whole profit and loss</Link>}
      >
        {rows.length ? <DataTable label={`Entries of ${head}`} columns={cols} rows={rows} rowKey={(r) => r.id} limit={PAGE} more={{ page, href }} wide /> : <EmptyState>Nothing is counted under {head} in {when}.</EmptyState>}
      </Section>
    </>
  );
}
