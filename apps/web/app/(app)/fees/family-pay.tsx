import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { Section } from "@/components/section";
import type { Column } from "@/lib/ux-rules";
import { ROUTE, dmy, familyPayments, planYears, rs, type FamilyPayment } from "./data";
import { PAY_REFUSED, PayForm } from "./pay-form";
import { PayWindow } from "./pay-window";
import { ReceiptSend } from "./receipts/send-icons";
import { sendTo } from "./receipts/data";

/** Record a payment on the family's own page: the same form as the Fees page, answered here. */
export async function RecordHere({ id, name, day, refused }: { id: string; name: string; day: string; refused?: string }) {
  return (
    <PayWindow key={refused ?? ""} title={`Payment from the ${name}`} open={Boolean(refused)}>
      {refused ? <Notice tone="terracotta" alert>{PAY_REFUSED[refused] ?? PAY_REFUSED.other} Nothing was recorded.</Notice> : null}
      <PayForm family={id} families={[]} years={await planYears()} day={day} to="family" />
    </PayWindow>
  );
}

/** Every payment of one family, newest first, each with its receipt and the buttons that send it. */
export async function FamilyPayments({ id }: { id: string }) {
  const [rows, send] = await Promise.all([familyPayments(id), sendTo(id)]);
  const columns: Column<FamilyPayment>[] = [
    { key: "on", label: "Paid on", keep: true, width: "8rem", value: (p) => dmy(p.paidOn) },
    { key: "amount", label: "Amount", keep: true, num: true, width: "8rem", value: (p) => rs(p.amount) },
    { key: "how", label: "How", width: "12rem", value: (p) => [ROUTE[p.route] ?? p.route, p.reference].filter(Boolean).join(" · ") },
    {
      key: "receipt", label: "Receipt", keep: true, width: "10rem", value: (p) => p.receipt ?? (p.reversed ? "reversed" : "no receipt"),
      cell: (p) => (p.receipt ? <Link href={`/fees/receipts?r=${encodeURIComponent(p.receipt)}`}>{p.receipt}</Link> : <span className="text-[var(--ink-muted)]">{p.reversed ? "reversed" : "no receipt"}</span>),
    },
    {
      key: "send", label: "Send the receipt", keep: true, value: (p) => (p.receipt ? "Send" : null),
      cell: (p) => (p.receipt ? <ReceiptSend no={p.receipt} wa={p.route === "brought_forward" ? [] : send.parents} email={send.emailable} back={`/fees?drawer=${id}&tab=payments`} /> : null),
    },
  ];
  return (
    <Section title="Payments" count={rows.length} label="Payments" why="Every payment from this family, newest first. WhatsApp opens the chat with the receipt's words filled in; email shows you the email before it goes.">
      {rows.length ? <DataTable label="Payments" columns={columns} rows={rows} rowKey={(p) => p.id} limit={rows.length} more={{ page: 1, href: () => "" }} /> : <EmptyState>No payment yet.</EmptyState>}
    </Section>
  );
}
