import { ActionAnchor, ActionButton } from "@/components/ui/action";
import { emailReceipt } from "./actions";

// A receipt sent from where the office is (Nimish 17 Dec): WhatsApp opens the chat with the receipt's words filled in, through
// the route that notes it was opened (the office presses send in WhatsApp; nothing is sent by the site); Email queues the PDF
// for the family's parents with an email, sent by the engine only while receipt emails are switched on (ADR 0252).
/** `icons`: the drawing alone, its words for a screen reader and a tooltip (a row of the Fees list, where width is short). */
export function ReceiptSend({ no, wa, email, back, sent, icons }: { no: string; wa: { id: string; first: string }[]; email: boolean; back: string; sent?: string | null; icons?: boolean }) {
  const r = encodeURIComponent(no);
  return (
    <span className="flex flex-wrap items-center gap-[var(--space-1)]" data-receipt-send={no}>
      {wa.map((p) => (
        <ActionAnchor key={p.id} kind="send" icon="whatsapp" small href={`/fees/receipts/whatsapp?r=${r}&parent=${p.id}`} target="_blank" rel="noopener" title={`Open WhatsApp to ${p.first} with receipt ${no}`}>
          {icons ? <span className="sr-only">WhatsApp {p.first}</span> : wa.length > 1 ? p.first : "WhatsApp"}
        </ActionAnchor>
      ))}
      {email ? (
        <form action={emailReceipt} className="contents">
          <input type="hidden" name="r" value={no} />
          <input type="hidden" name="back" value={back} />
          <ActionButton kind="send" icon="email" small title={`Email receipt ${no} as a PDF to the family's parents`}>{icons ? <span className="sr-only">Email</span> : "Email"}</ActionButton>
        </form>
      ) : null}
      {sent ? <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{sent}</span> : null}
    </span>
  );
}
