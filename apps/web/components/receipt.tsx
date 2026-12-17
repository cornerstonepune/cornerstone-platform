import type { ReactNode } from "react";
import { EntityLink } from "@/components/entity-link";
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
  /** the family and its children, where the page may link their names (ADR 0186); a receipt drawn without it is plain words */
  link?: { family: string; kids: string[] };
};

const list = (xs: ReactNode[]): ReactNode[] =>
  xs.flatMap((x, i) => [i === 0 ? "" : i === xs.length - 1 ? " and " : ", ", <span key={i}>{x}</span>]);

export const RECORDS = "As per school records";

/** When the money came: its day, or for a payment only the school's records hold, the day they held it by. */
export const whenWords = (r: Pick<Receipt, "paidOn" | "basis" | "knownBy">): string =>
  r.basis === "school_records" ? `Received on or before ${dateWords(r.knownBy ?? r.paidOn)}` : dateWords(r.paidOn);

export function modeWords(r: Pick<Receipt, "route" | "reference" | "bank" | "status"> & { basis?: string | null }): string {
  if (r.basis === "school_records") return RECORDS;
  if (r.route === "cheque") return [`Cheque ${r.reference ?? ""}`.trim(), r.bank ? ` · ${r.bank}` : "", r.status === "cheque_waiting" ? ", subject to clearing" : ""].join("");
  if (r.route === "transfer") return `Transfer${r.reference ? ` · ${r.reference}` : ""}`;
  return "Cash";
}

export function Receipt({ r }: { r: Receipt }) {
  const rule = "border-[var(--ink)]";
  return (
    <>
      <style>{"@page { size: A5 portrait; margin: 10mm; } @media print { body * { visibility: hidden; } [data-receipt], [data-receipt] * { visibility: visible; } [data-receipt] { position: absolute; inset: 0 auto auto 0; width: 148mm; box-shadow: none; } }"}</style>
    <article data-receipt className={`@container relative grid gap-[var(--space-3)] border ${rule} bg-[var(--panel)] p-[var(--space-4)] text-[var(--ink)]`}>
      <header className={`flex flex-col items-start justify-between @md:flex-row gap-[var(--space-2)] border-b ${rule} pb-[var(--space-2)]`}>
        <div>
          <h2 className="m-0">{r.school}</h2>
          <p className="m-0 font-[600]">RECEIPT</p>
        </div>
        <p className="m-0 shrink-0 @md:text-right">
          <span>Receipt {r.no}</span>
          <br />
          <span>{whenWords(r)}</span>
        </p>
      </header>
      <p className="m-0">
        Received from {list(r.link ? r.from.map((n) => <EntityLink key={n} kind="family" id={r.link?.family}>{n}</EntityLink>) : r.from)}
        {r.kids.length ? <> for {list(r.link ? r.kids.map((n, i) => <EntityLink key={i} kind="child" id={r.link?.kids[i]}>{n}</EntityLink>) : r.kids)}</> : ""}
      </p>
      <div className={`border-2 ${rule} p-[var(--space-2)]`}>
        <p className="m-0 text-[length:var(--text-title-section)] font-[600]">{rupees(r.amount)}</p>
        <p className="m-0">{r.words}</p>
      </div>
      <p className="m-0">{modeWords(r)}</p>
      <table className="w-full border-collapse">
        <tbody>
          {r.applied.map((a, i) => (
            <tr key={i}>
              <td className="py-[var(--space-0)]">{a.label}</td>
              <td className="py-[var(--space-0)] text-right">{rupees(a.amount)}</td>
            </tr>
          ))}
          <tr className={`border-t ${rule} font-[600]`}>
            <td className="pt-[var(--space-1)]">Total</td>
            <td className="pt-[var(--space-1)] text-right">{rupees(r.amount)}</td>
          </tr>
        </tbody>
      </table>
      {r.balanceAfter === null ? null : <p className="m-0">Balance after this payment: {rupees(r.balanceAfter)}</p>}
      {r.issuedOn ? (
        <p className="m-0 text-[length:var(--text-secondary)]">
          Issued {dateWords(r.issuedOn)} for a payment made before the school began numbering receipts.
          {r.basis === "school_records" ? " The school's fee records hold no date or reference for it." : ""}
        </p>
      ) : null}
      <footer className="mt-[var(--space-4)] grid justify-items-end gap-[var(--space-1)]">
        <p className={`m-0 border-t ${rule} pt-[var(--space-1)]`}>For {r.school}</p>
        <p className="m-0 text-[length:var(--text-secondary)]">This is a computer-made receipt.</p>
      </footer>
      {r.status === "cancelled" ? (
        <p
          className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-12 m-0 whitespace-nowrap border-4 ${rule} bg-[var(--panel)] px-[var(--space-3)] py-[var(--space-1)] text-[length:var(--text-title-section)] font-[700]`}
        >
          CANCELLED · {r.why === "bounced" ? "cheque bounced" : "reversed"} {dateWords(r.on)}
        </p>
      ) : null}
    </article>
    </>
  );
}
