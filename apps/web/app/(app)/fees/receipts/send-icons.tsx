import { ActionAnchor, ActionLink } from "@/components/ui/action";
import { receiptAt } from "./data";

// A receipt sent from where the office is (Nimish 17 Dec): WhatsApp opens the chat with the receipt's words filled in, through
// the route that notes it was opened (the office presses send in WhatsApp; nothing is sent by the site); Email opens the receipt
// with the email as it would go (who, subject, words, PDF) and only its Send queues it (Nimish 18 Dec: never one press), sent by
// the engine only while receipt emails are switched on (ADR 0252).
/** `icons`: the drawing alone, its words for a screen reader and a tooltip (a row of the Fees list, where width is short). */
export function ReceiptSend({ family, no, wa, email, sent, icons }: { family: string; no: string; wa: { id: string; first: string }[]; email: boolean; sent?: string | null; icons?: boolean }) {
  const r = encodeURIComponent(no);
  return (
    <span className="flex flex-wrap items-center gap-[var(--space-1)]" data-receipt-send={no}>
      {wa.map((p) => (
        <ActionAnchor key={p.id} kind="send" icon="whatsapp" small href={`/fees/receipts/whatsapp?r=${r}&parent=${p.id}`} target="_blank" rel="noopener" title={`Open WhatsApp to ${p.first} with receipt ${no}`}>
          {icons ? <span className="sr-only">WhatsApp {p.first}</span> : wa.length > 1 ? p.first : "WhatsApp"}
        </ActionAnchor>
      ))}
      {email ? (
        <ActionLink kind="send" icon="email" small href={receiptAt(family, no, true)} title={`See the email of receipt ${no} before it goes to the family's parents`}>
          {icons ? <span className="sr-only">Email</span> : "Email"}
        </ActionLink>
      ) : null}
      {sent ? <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{sent}</span> : null}
    </span>
  );
}
