import { rupees } from "@/lib/money-format";

// A GST tax invoice or credit note (SO-finance-gst, ADR 0285), in the receipt's letter (receipt.tsx). It says what rules 46 and 53 of the CGST Rules
// ask of a service sold inside the state to someone without a GSTIN. Every word and figure is the row's own, as issued.
export type InvoiceRows = {
  credit: boolean; number: string; date: string; entity: string; address: string; gstin: string; billTo: string; child: string | null; what: string; month: string;
  sac: string; rate: number; taxable: number; cgst: number; sgst: number; total: number; against: string | null; why: string | null; undone: string | null;
};

export function TaxInvoice({ i }: { i: InvoiceRows }) {
  const lines: [string, number][] = [["Value before tax", i.taxable], [`CGST ${i.rate / 2}%`, i.cgst], [`SGST ${i.rate / 2}%`, i.sgst]];
  return (
    <>
      <style>{"@page { size: A5 portrait; margin: 10mm; } @media print { body * { visibility: hidden; } [data-invoice], [data-invoice] * { visibility: visible; } [data-invoice] { position: absolute; inset: 0 auto auto 0; width: 128mm; box-shadow: none; border: 0; } }"}</style>
      <article data-invoice className="b-rcpt" data-block="TaxInvoice">
        <header className="b-rcpt-head">
          <div className="b-rcpt-from">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/Cornerstone-logo-lockup-colour.svg" alt="" className="b-rcpt-logo" />
            <p>
              <strong>{i.entity}</strong>
            </p>
            <p className="b-rcpt-letter">{i.address}</p>
            <p className="b-rcpt-letter">GSTIN {i.gstin}</p>
          </div>
          <div className="b-rcpt-what">
            <p className="b-rcpt-kind">{i.credit ? "CREDIT NOTE" : "TAX INVOICE"}</p>
            <p className="b-rcpt-no">{i.number}</p>
            <p className="b-rcpt-when">{i.date}</p>
          </div>
        </header>
        <p>
          <span className="b-rcpt-label">To </span>
          <strong>{i.billTo}</strong>
          {i.child ? ` · for ${i.child}` : ""}
        </p>
        {i.against ? (
          <p>
            Against tax invoice {i.against}. {i.why}
          </p>
        ) : null}
        <table className="b-rcpt-lines">
          <caption className="b-rcpt-label text-left">
            {i.what} · {i.month} · SAC {i.sac}
          </caption>
          <tbody>
            {lines.map(([what, n]) => (
              <tr key={what}>
                <td>{what}</td>
                <td className="b-num">{rupees(n)}</td>
              </tr>
            ))}
            <tr className="b-rcpt-total">
              <td>{i.credit ? "Total credited" : "Total, tax included"}</td>
              <td className="b-num">{rupees(i.total)}</td>
            </tr>
          </tbody>
        </table>
        <p className="b-rcpt-note">Place of supply: state code {i.gstin.slice(0, 2)}. Tax is not payable on reverse charge.</p>
        <div className="b-rcpt-sign">
          <p>For {i.entity}</p>
          <p className="b-rcpt-label">Authorised signatory</p>
        </div>
        {i.undone ? <p className="b-rcpt-stamp">UNDONE BY {i.undone}</p> : null}
      </article>
    </>
  );
}
