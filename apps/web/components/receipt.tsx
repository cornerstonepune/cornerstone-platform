import type { ReactNode } from "react";
import { EntityLink } from "@/components/entity-link";
import { COVERS_WORDS, receiptTitle, type Covers } from "@/lib/fee-services";
import { rupees } from "@/lib/money-format";
import { dateWords } from "@/lib/week";

// A receipt, drawn from its row of the view `fee_receipt` (SO-receipt, ADR 0165). The database wrote the number, the words, the
// split and the balance; this only says them. Black on white reads the same printed (the stamp is a word and a heavy edge).
export type Receipt = {
  no: string; school: string; paidOn: string; amount: number; words: string; route: string; reference: string | null; bank: string | null;
  applied: { label: string; amount: number }[]; balanceAfter: number | null; status: string; why: string | null; on: string | null;
  /** ADR 0252: 'school_records' when the school's sheet holds the payment with no date or reference; knownBy: the day it held it */
  basis?: string | null; knownBy?: string | null;
  /** the day an earlier receipt (an E number, ADR 0252) was issued, for a payment made before receipts began */
  issuedOn?: string | null;
  from: string[]; kids: string[];
  /** what the payment was for (ADR 0296): school, transport or care; null on a receipt from before payments were kept apart */
  covers?: string | null;
  /** the official receipt's letterhead lines and the signatory's signature (config fees.receipt_header / fees.receipt_signature) */
  letterhead?: string[]; signature?: { png: string; name: string | null } | null;
  /** the family and its children, where the page may link their names (ADR 0186); a receipt drawn without it is plain words */
  link?: { family: string; kids: string[] };
};

const list = (xs: ReactNode[]): ReactNode[] =>
  xs.flatMap((x, i) => [i === 0 ? "" : i === xs.length - 1 ? " and " : ", ", <span key={i}>{x}</span>]);

export const RECORDS = "As per school records";

/** A line's words, its child's name linked where the page may link it (ADR 0186): the view writes a child's line as "<what> · <child>". */
function lineWords(r: Receipt, label: string): ReactNode {
  const at = label.lastIndexOf(" · ");
  const i = at < 0 || !r.link ? -1 : r.kids.indexOf(label.slice(at + 3));
  if (i < 0) return label;
  return <>{label.slice(0, at)} · <EntityLink kind="child" id={r.link?.kids[i]}>{r.kids[i]}</EntityLink></>;
}

/** When the money came: its day, or for a payment only the school's records hold, the day they held it by. */
export const whenWords = (r: Pick<Receipt, "paidOn" | "basis" | "knownBy">): string =>
  r.basis === "school_records" ? `Received on or before ${dateWords(r.knownBy ?? r.paidOn)}` : dateWords(r.paidOn);

export function modeWords(r: Pick<Receipt, "route" | "reference" | "bank" | "status"> & { basis?: string | null }): string {
  if (r.basis === "school_records") return RECORDS;
  if (r.route === "cheque") return [`Cheque ${r.reference ?? ""}`.trim(), r.bank ? ` · ${r.bank}` : "", r.status === "cheque_waiting" ? ", subject to clearing" : ""].join("");
  if (r.route === "transfer") return `Transfer${r.reference ? ` · ${r.reference}` : ""}`;
  return "Cash";
}

/** The official receipt (Nimish 17 Dec), as the parent's PDF draws it (packages/engine/engine/fees/receipt_pdf.py): the logo and the
 *  school's letterhead, its title (what it is for) with its number and day, who paid for whom, the amount in figures and words, how it was paid, its
 *  lines and total, and the authorised signatory's signature. Black on white, the brand's clay on the title and the rule only, so it
 *  reads the same printed. */
export function Receipt({ r }: { r: Receipt }) {
  const covers = r.covers && r.covers in COVERS_WORDS ? COVERS_WORDS[r.covers as Covers] : null;
  const issuer = r.letterhead?.[0] ?? r.school;
  return (
    <>
      <style>{"@page { size: A5 portrait; margin: 10mm; } @media print { body * { visibility: hidden; } [data-receipt], [data-receipt] * { visibility: visible; } [data-receipt] { position: absolute; inset: 0 auto auto 0; width: 148mm; box-shadow: none; border: 0; } }"}</style>
      <article data-receipt className="b-rcpt" data-block="Receipt">
        <header className="b-rcpt-head">
          <div className="b-rcpt-from">
            {/* the lockup exactly as given (docs/brand/cornerstone-logo), never recoloured; a vector the server never resizes */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/Cornerstone-logo-lockup-colour.svg" alt={r.school} className="b-rcpt-logo" />
            {(r.letterhead ?? []).map((l) => (
              <p key={l} className="b-rcpt-letter">{l}</p>
            ))}
          </div>
          <div className="b-rcpt-what">
            <p className="b-rcpt-kind">{receiptTitle(r.covers)}</p>
            <p className="b-rcpt-no">Receipt {r.no}</p>
            <p className="b-rcpt-when">{whenWords(r)}</p>
          </div>
        </header>
        <p className="m-0">
          Received with thanks from {list(r.link ? r.from.map((n) => <EntityLink key={n} kind="family" id={r.link?.family}>{n}</EntityLink>) : r.from)}
          {r.kids.length ? <> for {list(r.link ? r.kids.map((n, i) => <EntityLink key={i} kind="child" id={r.link?.kids[i]}>{n}</EntityLink>) : r.kids)}</> : ""}
        </p>
        <div className="b-rcpt-amount">
          <p className="b-rcpt-big">{rupees(r.amount)}</p>
          <p className="m-0">{r.words}</p>
        </div>
        <p className="m-0">
          <span className="b-rcpt-label">Paid by </span>
          <span>{modeWords(r)}</span>
        </p>
        <table className="b-rcpt-lines">
          <tbody>
            {r.applied.map((a, i) => (
              <tr key={i}>
                <td>{lineWords(r, a.label)}</td>
                <td className="b-num">{rupees(a.amount)}</td>
              </tr>
            ))}
            <tr className="b-rcpt-total">
              <td>Total</td>
              <td className="b-num">{rupees(r.amount)}</td>
            </tr>
          </tbody>
        </table>
        {r.balanceAfter === null ? null : <p className="m-0">{covers ? `${covers} still to pay after this payment` : "Balance after this payment"}: <span className="b-num">{rupees(r.balanceAfter)}</span></p>}
        {r.issuedOn ? (
          <p className="b-rcpt-note">
            Issued {dateWords(r.issuedOn)} for a payment made before the school began numbering receipts.
            {r.basis === "school_records" ? " The school's fee records hold no date or reference for it." : ""}
          </p>
        ) : null}
        <footer className="b-rcpt-sign">
          {/* the signature is a small PNG from config, inline (data:), so there is nothing for next/image to optimise */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {r.signature ? <img src={`data:image/png;base64,${r.signature.png}`} alt={r.signature.name ? `Signature of ${r.signature.name}` : "Signature"} className="b-rcpt-sig" /> : <span className="b-rcpt-sig" aria-hidden="true" />}
          {r.signature?.name ? <p className="m-0">{r.signature.name}</p> : null}
          <p className="m-0 font-semibold">Authorised signatory</p>
          <p className="b-rcpt-note">For {issuer}</p>
        </footer>
        {r.status === "cancelled" ? (
          <p className="b-rcpt-stamp">
            CANCELLED · {r.why === "bounced" ? "cheque bounced" : "reversed"} {dateWords(r.on)}
          </p>
        ) : null}
      </article>
    </>
  );
}
