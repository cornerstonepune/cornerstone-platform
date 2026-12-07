import { rupees } from "@/lib/money-format";
import { dateWords } from "@/lib/week";

// A receipt, drawn from its row of the view `fee_receipt` (SO-receipt, ADR 0165). The database wrote the number, the words, the
// split and the balance; this only says them. Black on white reads the same printed (the stamp is a word and a heavy edge).
export type Receipt = {
  no: string; school: string; paidOn: string; amount: number; words: string; route: string; reference: string | null; bank: string | null;
  applied: { label: string; amount: number }[]; balanceAfter: number; status: string; why: string | null; on: string | null;
  from: string[]; kids: string[];
};

const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : (xs[0] ?? ""));

export function modeWords(r: Pick<Receipt, "route" | "reference" | "bank" | "status">): string {
  if (r.route === "cheque") return [`Cheque ${r.reference ?? ""}`.trim(), r.bank ? ` · ${r.bank}` : "", r.status === "cheque_waiting" ? ", subject to clearing" : ""].join("");
  if (r.route === "transfer") return `Transfer${r.reference ? ` · ${r.reference}` : ""}`;
  return "Cash";
}

export function Receipt({ r }: { r: Receipt }) {
  return (
    <article data-receipt className="grid gap-[var(--space-2)] border border-[var(--ink)] bg-[var(--panel)] p-[var(--space-3)] text-[var(--ink)]">
      <header>
        <h2 className="m-0">{r.school}</h2>
        <p className="m-0">Receipt {r.no}</p>
        <p className="m-0">{dateWords(r.paidOn)}</p>
      </header>
      {r.status === "cancelled" ? (
        <p className="m-0 border-2 border-[var(--ink)] p-[var(--space-1)] font-[500]">
          CANCELLED · {r.why === "bounced" ? "cheque bounced" : "reversed"} {dateWords(r.on)}
        </p>
      ) : null}
      <p className="m-0">
        Received from {list(r.from)}
        {r.kids.length ? ` for ${list(r.kids)}` : ""}
      </p>
      <p className="m-0">
        <strong>{rupees(r.amount)}</strong>
      </p>
      <p className="m-0">{r.words}</p>
      <p className="m-0">{modeWords(r)}</p>
      <ul className="m-0 grid list-none gap-[var(--space-0)] p-0">
        {r.applied.map((a, i) => (
          <li key={i} className="flex justify-between gap-[var(--space-2)]">
            <span>{a.label}</span>
            <span>{rupees(a.amount)}</span>
          </li>
        ))}
      </ul>
      <p className="m-0">Balance after this payment: {rupees(r.balanceAfter)}</p>
    </article>
  );
}
