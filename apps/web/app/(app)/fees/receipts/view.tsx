import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { Receipt, whenWords } from "@/components/receipt";
import { Button } from "@/components/ui/button";
import { emailReceipt, testReceipt } from "./actions";
import { mobile, one, whatsapp } from "./data";

type Opened = NonNullable<Awaited<ReturnType<typeof one>>>;

// One receipt opened at its family (Nimish 17-18 Dec: receipts live at the family, no page of their own, and the receipt shown
// full): the official receipt on the left as the parent gets it, its ways out on the right (WhatsApp to each parent with a
// mobile, email to the parents, a test to yourself, print), what was sent so far, and the way back to the family's payments.
export function ReceiptView({ r, said, back }: { r: Opened; said?: string; back: string }) {
  const phones = r.parents.filter((p) => mobile(p.phone));
  const emails = r.parents.some((p) => p.email);
  return (
    <div className="b-rcpt-view" data-receipt-view={r.no}>
      <Receipt r={r} />
      <aside className="b-rcpt-acts" aria-label="Send or print this receipt">
        {said ? <p className="m-0 font-semibold" role="status">{said}</p> : null}
        {phones.map((p) => (
          <Button key={p.id} asChild icon="whatsapp" className="min-w-0 whitespace-normal">
            <a href={whatsapp(p.phone as string, p.first, r, r.school)} target="_blank" rel="noopener">
              <span>Send to <EntityLink kind="family" id={r.link.family} inside>{p.first}</EntityLink> on WhatsApp</span>
            </a>
          </Button>
        ))}
        {emails ? (
          <form action={emailReceipt}>
            <input type="hidden" name="r" value={r.no} />
            <Button type="submit" icon="email" variant="secondary" className="w-full">Email to parents</Button>
          </form>
        ) : null}
        <form action={testReceipt}>
          <input type="hidden" name="r" value={r.no} />
          <Button type="submit" variant="outline" className="w-full">Email me a test</Button>
        </form>
        <Button asChild variant="secondary">
          <Link href={`/fees/receipts/print?r=${encodeURIComponent(r.no)}`}>Print</Link>
        </Button>
        <p className="m-0 text-[length:var(--text-secondary)] text-[var(--ink-muted)]">
          {phones.length ? "" : "No parent's mobile on file. "}
          {emails ? "" : "No parent's email on file. "}
          {r.sent ? `So far: ${r.sent}.` : "Not sent yet."} {whenWords(r)}.
        </p>
        <p className="m-0">
          <Link href={back}>Back to the family&rsquo;s payments</Link>
        </p>
      </aside>
    </div>
  );
}
