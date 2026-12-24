import { DataTable } from "@/components/data-table";
import Link from "@/components/link";
import { type Receipt, whenWords } from "@/components/receipt";
import { StatusChip } from "@/components/status-chip";
import { sql } from "@/lib/db";
import { forWords } from "@/lib/fee-services";
import { rs } from "@/lib/money-format";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";

export type PaymentRow = { no: string; paidOn: string; amount: number; words: string; route: string; reference: string | null; applied: Receipt["applied"]; balanceAfter: number | null; status: string; why: string | null; on: string | null; basis: string | null; knownBy: string | null; covers: string | null; services: string[] };

// SO-receipt frame 3 (ADR 0165): the signed-in parent's own family's receipts, only through `pii.parent_receipts(parent[, no])`.
// A number that is not theirs comes back as no row, the same as one that does not exist: nothing of it is shown.
export const parentReceipts = (me: string, no?: string) => sql<PaymentRow[]>`
  select receipt_no as no, paid_on::text as "paidOn", amount::float8 as amount, receipt_words as words, route, reference,
         receipt_applied as applied, receipt_balance_after::float8 as "balanceAfter", status, cancelled_why as why, cancelled_on::text as "on",
         basis, known_by::text as "knownBy", covers, services
  from pii.parent_receipts(${me}${no ? sql`, ${no}` : sql``})`;

const HOW: Record<string, string> = { transfer: "Transfer", cheque: "Cheque", cash: "Cash", brought_forward: "School records" };

const COLUMNS: Column<PaymentRow>[] = [
  { key: "date", label: "Paid on", keep: true, width: "10rem", value: (r) => (r.basis ? whenWords(r).replace("Received on or before", "By") : dateWords(r.paidOn)) },
  { key: "no", label: "Receipt", keep: true, width: "10rem", value: (r) => r.no, cell: (r) => <Link href={`/parent/receipts?r=${encodeURIComponent(r.no)}`}>{r.no}</Link> },
  { key: "for", label: "For", keep: true, width: "10rem", value: (r) => forWords(r.services) || "Fees" },
  { key: "how", label: "How", width: "8rem", value: (r) => HOW[r.route] ?? r.route },
  { key: "amount", label: "Amount", keep: true, num: true, width: "8rem", value: (r) => rs(r.amount) },
  {
    key: "status", label: "Status", status: true, keep: true, width: "9rem", value: (r) => r.status,
    cell: (r) => <StatusChip state={r.status === "issued" ? "done" : r.status === "cancelled" ? "notDone" : "waiting"} words={r.status === "cheque_waiting" ? "cheque waiting" : r.status} compact />,
  },
];

/** Every payment the school recorded for the family, newest first, one row each with its receipt: the family's statement of money in.
 *  A family's receipts are few, so the table is whole (no pages, ADR 0213 rule 12). */
export function PaymentsTable({ rows }: { rows: readonly PaymentRow[] }) {
  return <DataTable label="Payments" columns={COLUMNS} rows={rows} rowKey={(r) => r.no} limit={Math.max(rows.length, 1)} more={{ page: 1, href: () => "/parent/receipts" }} />;
}

export type StatementRow = { id: string; on: string; entry: "charge" | "payment"; label: string | null; child: string | null; year: string | null; route: string | null; no: string | null; charged: number; paid: number; balance: number; due: boolean; services: string[] };

// ADR 0215: every charge and payment of the signed-in parent's own family, oldest first, with the running balance; only through
// `pii.parent_statement(parent)`. A reversed row and its reversal never reach here.
export const parentStatement = (me: string) => sql<StatementRow[]>`
  select id::text as id, on_date::text as "on", entry, label, child_first_name as child, year_label as year, route, receipt_no as no,
         charged::float8 as charged, paid::float8 as paid, balance::float8 as balance, due, services
  from pii.parent_statement(${me})`;

const whole = (n: number) => rs(n);

// a charge's line names its child: a column of its own would push the table past the page now that "For" has one (ADR 0296)
const chargeWords = (r: StatementRow) => `${r.label}${r.year ? ` ${r.year}` : ""}${r.child ? ` · ${r.child}` : ""}`;

const STATEMENT: Column<StatementRow>[] = [
  { key: "date", label: "Date", keep: true, width: "8.5rem", value: (r) => dateWords(r.on) },
  {
    key: "what", label: "What", keep: true,
    value: (r) => (r.entry === "payment" ? `Payment · ${HOW[r.route ?? ""] ?? r.route}${r.no ? ` · ${r.no}` : ""}` : chargeWords(r)),
    // a payment's receipt opens from its own line, so the table needs no receipt column to fit the page
    cell: (r) => (r.entry === "payment" ? <>Payment · {HOW[r.route ?? ""] ?? r.route}{r.no ? <> · <Link href={`/parent/receipts?r=${encodeURIComponent(r.no)}`}>{r.no}</Link></> : null}</> : chargeWords(r)),
  },
  { key: "for", label: "For", width: "9rem", value: (r) => forWords(r.services) || null },
  { key: "charged", label: "Charged", num: true, width: "7rem", value: (r) => (r.charged ? whole(r.charged) : null) },
  { key: "paid", label: "Paid", num: true, width: "7rem", value: (r) => (r.paid ? whole(r.paid) : null) },
  { key: "balance", label: "Balance", keep: true, num: true, width: "9rem", value: (r) => (r.balance < 0 ? `${whole(-r.balance)} ahead` : whole(r.balance)) },
];

/** The family's statement so far (ADR 0215): charges whose day has come and every payment recorded (a cheque dated ahead included,
 *  as the year card's Paid counts it); an instalment still to come stays on the year card's "Next payment". The balance runs over
 *  the rows shown, so the last one is what is owed today. A family's rows are few, so the table is whole (ADR 0213 rule 12). */
export const statementSoFar = (rows: readonly StatementRow[]) => {
  let cents = 0;
  return rows
    .filter((r) => r.due || r.entry === "payment")
    .map((r) => ((cents += Math.round((r.charged - r.paid) * 100)), { ...r, balance: cents / 100 }));
};

export function StatementTable({ rows }: { rows: readonly StatementRow[] }) {
  return <DataTable label="Statement" columns={STATEMENT} rows={rows} rowKey={(r) => r.id} limit={Math.max(rows.length, 1)} more={{ page: 1, href: () => "/parent/pay" }} />;
}
