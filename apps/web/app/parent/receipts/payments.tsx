import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import type { Receipt } from "@/components/receipt";
import { StatusChip } from "@/components/status-chip";
import { sql } from "@/lib/db";
import { rupees } from "@/lib/money-format";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";

export type PaymentRow = { no: string; paidOn: string; amount: number; words: string; route: string; reference: string | null; applied: Receipt["applied"]; balanceAfter: number; status: string; why: string | null; on: string | null };

// SO-receipt frame 3 (ADR 0165): the signed-in parent's own family's receipts, only through `pii.parent_receipts(parent[, no])`.
// A number that is not theirs comes back as no row, the same as one that does not exist: nothing of it is shown.
export const parentReceipts = (me: string, no?: string) => sql<PaymentRow[]>`
  select receipt_no as no, paid_on::text as "paidOn", amount::float8 as amount, receipt_words as words, route, reference,
         receipt_applied as applied, receipt_balance_after::float8 as "balanceAfter", status, cancelled_why as why, cancelled_on::text as "on"
  from pii.parent_receipts(${me}${no ? sql`, ${no}` : sql``})`;

const HOW: Record<string, string> = { transfer: "Transfer", cheque: "Cheque", cash: "Cash", brought_forward: "From last year" };

const COLUMNS: Column<PaymentRow>[] = [
  { key: "date", label: "Paid on", keep: true, value: (r) => dateWords(r.paidOn) },
  { key: "no", label: "Receipt", keep: true, value: (r) => r.no, cell: (r) => <Link href={`/parent/receipts?r=${encodeURIComponent(r.no)}`}>{r.no}</Link> },
  { key: "how", label: "How", value: (r) => HOW[r.route] ?? r.route },
  { key: "amount", label: "Amount", keep: true, num: true, value: (r) => rupees(r.amount) },
  {
    key: "status", label: "Status", status: true, keep: true, value: (r) => r.status,
    cell: (r) => <StatusChip state={r.status === "issued" ? "done" : r.status === "cancelled" ? "notDone" : "waiting"} words={r.status === "cheque_waiting" ? "cheque waiting" : r.status} compact />,
  },
];

/** Every payment the school recorded for the family, newest first, one row each with its receipt: the family's statement of money in.
 *  A family's receipts are few, so the table is whole (no pages, ADR 0213 rule 12). */
export function PaymentsTable({ rows }: { rows: readonly PaymentRow[] }) {
  return <DataTable label="Payments" columns={COLUMNS} rows={rows} rowKey={(r) => r.no} limit={Math.max(rows.length, 1)} more={{ page: 1, href: () => "/parent/receipts" }} />;
}
