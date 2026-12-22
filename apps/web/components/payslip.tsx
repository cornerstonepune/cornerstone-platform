import { rupees } from "@/lib/money-format";

// One month's payslip (SO-finance-pay, ADR 0286), in the receipt's letter (receipt.tsx): the employer, who and which month, what was earned, what was
// kept back, the claims paid with it as a part of their own, and what reached the bank. Black on white reads the same printed.
export type PayslipRows = {
  employer: string; name: string; role: string | null; month: string; closed: boolean; paid: string | null; reference: string | null;
  days: number; unpaidDays: number; earned: [string, number][]; kept: [string, number][]; claims: number; net: number;
};

const Part = ({ title, rows, total }: { title: string; rows: [string, number][]; total: [string, number] }) => (
  <table className="b-rcpt-lines">
    <caption className="b-rcpt-label text-left">{title}</caption>
    <tbody>
      {rows.map(([what, n]) => (
        <tr key={what}>
          <td>{what}</td>
          <td className="b-num">{rupees(n)}</td>
        </tr>
      ))}
      <tr className="b-rcpt-total">
        <td>{total[0]}</td>
        <td className="b-num">{rupees(total[1])}</td>
      </tr>
    </tbody>
  </table>
);
const sum = (rows: [string, number][]) => rows.reduce((t, [, n]) => t + n, 0);

export function Payslip({ p }: { p: PayslipRows }) {
  return (
    <>
      <style>{"@page { size: A5 portrait; margin: 10mm; } @media print { body * { visibility: hidden; } [data-payslip], [data-payslip] * { visibility: visible; } [data-payslip] { position: absolute; inset: 0 auto auto 0; width: 128mm; box-shadow: none; border: 0; } }"}</style>
      <article data-payslip className="b-rcpt" data-block="Payslip">
        <header className="b-rcpt-head">
          <div className="b-rcpt-from">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/Cornerstone-logo-lockup-colour.svg" alt="" className="b-rcpt-logo" />
            <p className="b-rcpt-letter">{p.employer}</p>
          </div>
          <div className="b-rcpt-what">
            <p className="b-rcpt-kind">PAYSLIP</p>
            <p className="b-rcpt-no">{p.month}</p>
            {p.paid ? <p className="b-rcpt-when">Paid {p.paid}</p> : null}
          </div>
        </header>
        <p>
          <strong>{p.name}</strong>
          {p.role ? ` · ${p.role}` : ""}
        </p>
        <p className="b-rcpt-label">
          {p.days - p.unpaidDays} of {p.days} days paid
        </p>
        <Part title="Earned" rows={p.earned} total={["Pay", sum(p.earned)]} />
        {p.kept.length ? <Part title="Kept back" rows={p.kept} total={["Total kept back", sum(p.kept)]} /> : null}
        {p.claims ? <Part title="Paid back to you, not income" rows={[["Approved claims", p.claims]]} total={["Total paid back", p.claims]} /> : null}
        <div className="b-rcpt-amount">
          <p className="b-rcpt-label">{p.closed ? "Paid to your bank" : "To pay"}</p>
          <p className="b-rcpt-big">{rupees(p.net)}</p>
          {p.reference ? <p className="b-rcpt-label">Reference {p.reference}</p> : null}
        </div>
        {p.closed ? null : <p className="b-rcpt-stamp">DRAFT</p>}
      </article>
    </>
  );
}
