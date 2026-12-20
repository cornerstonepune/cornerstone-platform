import { EntityLink } from "@/components/entity-link";
import Link from "@/components/link";
import { Receipt, whenWords } from "@/components/receipt";
import { Button } from "@/components/ui/button";
import { emailReceipt, testReceipt } from "./actions";
import { mobile, one, whatsapp, type EmailPreview, type Waiting } from "./data";

type Opened = NonNullable<Awaited<ReturnType<typeof one>>>;

// One receipt opened at its family (Nimish 17-18 Dec: receipts live at the family, no page of their own, and the receipt shown
// full): the official receipt on the left as the parent gets it, its ways out on the right (WhatsApp to each parent with a
// mobile, email to the parents, a test to yourself, print), what was sent so far, and the way back to the family's payments.
export function ReceiptView({ r, said, back, check }: { r: Opened; said?: string; back: string; check?: { waiting: Waiting[]; words: EmailPreview; on: boolean } }) {
  const phones = r.parents.filter((p) => mobile(p.phone));
  const emails = r.parents.some((p) => p.email);
  const self = `/fees/receipts?r=${encodeURIComponent(r.no)}`;
  return (
    <div className="b-rcpt-view" data-receipt-view={r.no}>
      <Receipt r={r} />
      <aside className="b-rcpt-acts" aria-label="Send or print this receipt">
        {said ? <p className="m-0 font-semibold" role="status">{said}</p> : null}
        {phones.map((p) => (
          <Button key={p.id} asChild icon="whatsapp" className="min-w-0 whitespace-normal">
            <a href={whatsapp(p.phone as string, p.first, r, r.school, r.waWords)} target="_blank" rel="noopener">
              <span>Send to <EntityLink kind="family" id={r.link.family} inside>{p.first}</EntityLink> on WhatsApp</span>
            </a>
          </Button>
        ))}
        {/* an email is never sent on one press (Nimish 18 Dec): Email opens what would go, and only its Send queues it */}
        {check ? (
          <EmailCheck waiting={check.waiting} words={check.words} on={check.on} action={emailReceipt} cancel={self} fields={{ r: r.no }} />
        ) : emails ? (
          <Button asChild icon="email" variant="secondary">
            <Link href={`${self}&preview=email`}>Email to parents…</Link>
          </Button>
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

// What an email press would send, shown before anything is queued (Nimish 18 Dec: "what's the template of the email? What's the
// subject?"): each parent and address, the subject, the words and the PDF's name, then one explicit Send. The words are the
// engine's own (engine/fees/receipts.py email_words), fixed today; the message templates of thread "Merge notices and messages"
// replace them, and this check then shows the template's words the same way.
export function EmailCheck({ waiting, words, on, action, cancel, fields, many }: {
  waiting: Waiting[]; words: EmailPreview; on: boolean; action: (f: FormData) => Promise<void>; cancel: string;
  fields: Record<string, string | string[]>; many?: boolean;
}) {
  const label = "text-[length:var(--text-label)] font-semibold text-[var(--ink-muted)]";
  return (
    <section className="b-mailcheck" aria-label="Check the email before it goes" data-email-check>
      <h3 className="m-0 text-[length:var(--text-body)] font-semibold">Check the email before it goes</h3>
      {waiting.length === 0 ? (
        <p className="m-0">Nothing to send: no parent here has an email on file, or each one already has this receipt.</p>
      ) : (
        <>
          <div>
            <p className={`m-0 ${label}`}>To</p>
            <ul className="b-mailcheck-to">
              {waiting.map((w) => (
                <li key={`${w.no}-${w.email}`}>
                  {many ? <span className="num">{w.no} · </span> : null}
                  {w.first}{many && w.last ? ` ${w.last}` : ""} <span className="text-[var(--ink-muted)]">&lt;{w.email}&gt;</span>
                </li>
              ))}
            </ul>
          </div>
          {"error" in words ? (
            <p className="m-0" role="alert">{words.error} Nothing was sent.</p>
          ) : (
            <>
              <div>
                <p className={`m-0 ${label}`}>Subject</p>
                <p className="m-0 font-semibold">{words.subject}</p>
              </div>
              <div>
                <p className={`m-0 ${label}`}>Words{many ? `, as the first one reads` : ""}</p>
                <p className="b-mailcheck-words">{words.text}</p>
                <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">Each parent is greeted by their own first name.</p>
              </div>
              <div>
                <p className={`m-0 ${label}`}>Attached</p>
                <p className="m-0">{many ? "Each receipt as its own PDF" : words.attachment}</p>
              </div>
            </>
          )}
          {on ? null : <p className="m-0 text-[var(--state-wait)]">Receipt emails are switched off: Send puts these in the queue, and they go only once emails are switched on.</p>}
          {"error" in words ? null : (
            <form action={action} className="flex flex-wrap items-center gap-[var(--space-2)]">
              {Object.entries(fields).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map((x) => <input key={`${k}-${x}`} type="hidden" name={k} value={x} />))}
              <input type="hidden" name="seen" value="1" />
              <Button type="submit" icon="email">Send {waiting.length} {waiting.length === 1 ? "email" : "emails"}</Button>
              <Link href={cancel}>Cancel</Link>
            </form>
          )}
        </>
      )}
      {waiting.length === 0 ? <Link href={cancel}>Back</Link> : null}
    </section>
  );
}
