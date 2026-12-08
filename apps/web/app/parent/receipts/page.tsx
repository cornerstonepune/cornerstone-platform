import { PrintButton } from "@/app/(app)/fees/receipts/print/print-button";
import { BareFrame } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { Receipt } from "@/components/receipt";
import { StatusChip } from "@/components/status-chip";
import { sql } from "@/lib/db";
import { rupees } from "@/lib/money-format";
import { parentPage } from "@/lib/parent-session";
import { school } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
type Row = { no: string; paidOn: string; amount: number; words: string; route: string; reference: string | null; applied: Receipt["applied"]; balanceAfter: number; status: string; why: string | null; on: string | null };

// SO-receipt frame 3 (ADR 0165): the signed-in parent's own family's receipts, only through `pii.parent_receipts(parent[, no])`.
// A number that is not theirs comes back as no row, the same as one that does not exist: nothing of it is shown.
const DOOR = (me: string, no?: string) => sql<Row[]>`
  select receipt_no as no, paid_on::text as "paidOn", amount::float8 as amount, receipt_words as words, route, reference,
         receipt_applied as applied, receipt_balance_after::float8 as "balanceAfter", status, cancelled_why as why, cancelled_on::text as "on"
  from pii.parent_receipts(${me}${no ? sql`, ${no}` : sql``})`;

const COLUMNS: Column<Row>[] = [
  { key: "no", label: "Receipt", keep: true, value: (r) => r.no, cell: (r) => <Link href={`/parent/receipts?r=${encodeURIComponent(r.no)}`}>{r.no}</Link> },
  { key: "date", label: "Date", keep: true, value: (r) => dateWords(r.paidOn) },
  { key: "amount", label: "Amount", keep: true, num: true, value: (r) => rupees(r.amount) },
  {
    key: "status", label: "Status", status: true, keep: true, value: (r) => r.status,
    cell: (r) => <StatusChip state={r.status === "issued" ? "done" : r.status === "cancelled" ? "notDone" : "waiting"} words={r.status === "cheque_waiting" ? "cheque waiting" : r.status} compact />,
  },
];

export default async function ParentReceipts({ searchParams }: Props) {
  const me = await parentPage(); // the check: parentPage() falls back to requireParent()
  const q = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const no = first(q.r).trim().slice(0, 40);
  const [rows, children] = await Promise.all([
    DOOR(me.id, no || undefined),
    sql<{ first_name: string; last_name: string }[]>`select first_name, last_name from pii.parent_children(${me.id})`,
  ]);
  const back = (
    <p className="mb-2">
      <Link href="/parent" className="underline">
        ← Home
      </Link>
    </p>
  );

  if (no) {
    const r = rows[0];
    if (!r) {
      return (
        <BareFrame view={me}>
          {back}
          <Notice tone="terracotta">This receipt is not one of yours.</Notice>
          <p className="mt-2"><Link href="/parent/receipts" className="underline">← All receipts</Link></p>
        </BareFrame>
      );
    }
    const [t] = await sql<{ name: string }[]>`select name from tenant where id = ${school()}`;
    const family = children[0] ? `the ${children[0].last_name} family` : "the family";
    return (
      <BareFrame view={me}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-[var(--space-1)]">
          <Link href="/parent/receipts" className="underline">← All receipts</Link>
          <PrintButton label="Print or save" />
        </div>
        <Receipt r={{ ...r, school: t?.name ?? "", bank: null, from: [family], kids: children.map((c) => c.first_name) }} />
      </BareFrame>
    );
  }

  return (
    <BareFrame view={me}>
      {back}
      <h1 className="mb-2 text-[length:var(--text-title-page)] leading-tight">Receipts</h1>
      {rows.length ? <DataTable label="Receipts" columns={COLUMNS} rows={rows} rowKey={(r) => r.no} more={{ page: Number(first(q.page)) || 1, href: (n: number) => `/parent/receipts?page=${n}` }} /> : <p className="text-[var(--ink-muted)]">No receipts yet. Each payment the school records gets one.</p>}
    </BareFrame>
  );
}
