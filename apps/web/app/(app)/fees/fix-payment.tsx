"use client";

import { useState, type ReactNode } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { forOptions } from "@/lib/fee-services";
import { rs } from "@/lib/money-format";

type Option = { id: string; name: string };
export type Paid = { id: string; amount: number; paidOn: string; route: string; reference: string | null; bank: string | null; forYear: string | null; receipt: string | null };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dmy = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}-${MONTHS[Number(m) - 1] ?? m}-${y}`;
};
const WORD: Record<string, string> = { transfer: "Transfer", cheque: "Cheque", cash: "Cash" };
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

/** A wrong payment fixed in place, never deleted (ADR 0185 item 14). Fix → Reverse (why) or Correct (what it should have been, and why),
 *  then a review saying what happens, then Confirm. Reverse posts to reversePayment, Correct to correctPayment: each adds lines with the
 *  reason and who, and the old receipt reads cancelled. Nothing is sent before Confirm. */
export function FixPayment({ p, family, from, families, years, reverse, correct }: {
  p: Paid; family: string; from: string; families: Option[]; years: string[];
  reverse: (form: FormData) => Promise<void>; correct: (form: FormData) => Promise<void>;
}) {
  const [step, setStep] = useState<"idle" | "choose" | "reverse" | "correct" | "review">("idle");
  const [mode, setMode] = useState<"reverse" | "correct">("reverse");
  const [why, setWhy] = useState("");
  const [said, setSaid] = useState("");
  const [to, setTo] = useState(family);
  const [amount, setAmount] = useState(String(p.amount));
  const [on, setOn] = useState(p.paidOn);
  const [route, setRoute] = useState(WORD[p.route] ? p.route : "transfer");
  const [reference, setReference] = useState(p.reference ?? "");
  const [bank, setBank] = useState(p.bank ?? "");
  const [year, setYear] = useState(p.forYear ?? "");
  const list = families.some((f) => f.id === family) ? families : [{ id: family, name: "This family" }, ...families];
  const says = (v: string) => (v ? forOptions(years, p.forYear).find(([k]) => k === v)?.[1] ?? v : "the oldest charge first");
  const clean = amount.replace(/[,\s]/g, "");

  const review = () => {
    if (mode === "correct") {
      if (!/^\d{1,8}(\.\d{1,2})?$/.test(clean) || Number(clean) <= 0) return setSaid("The amount must be a number above 0, with at most 2 decimals.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) return setSaid("Paid on must be a date.");
      if (!reference.trim()) return setSaid(route === "cheque" ? "A cheque is recorded with its number." : route === "cash" ? "Cash is recorded with its receipt number." : "A bank transfer is recorded with its reference (UTR).");
    }
    if (!why.trim()) return setSaid("Say why: it is shown in the history.");
    setSaid("");
    setStep("review");
  };

  // a wrong payment is put right in a window over the page, so its row keeps one small button (ADR 0334)
  const inWindow = (body: ReactNode) => (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setStep("choose")}>Fix</Button>
      <Dialog open={step !== "idle"} onClose={() => setStep("idle")} title={`${rs(p.amount)} paid on ${dmy(p.paidOn)}`}>{body}</Dialog>
    </>
  );
  if (step === "idle") return inWindow(null);
  if (step === "choose")
    return inWindow(
      <div className="flex flex-wrap gap-[var(--space-2)]">
        <Button type="button" variant="outline" size="sm" onClick={() => { setMode("reverse"); setStep("reverse"); }}>Reverse</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => { setMode("correct"); setStep("correct"); }}>Correct</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setStep("idle")}>Cancel</Button>
      </div>,
    );

  const changes: string[] = [];
  if (mode === "correct") {
    const n = Number(clean);
    changes.push(n === p.amount ? `${rs(p.amount)}, amount unchanged` : `${rs(p.amount)} → ${rs(n)}`);
    if (to !== family) changes.push(`Moves to the ${list.find((f) => f.id === to)?.name ?? "other"} family`);
    if (on !== p.paidOn) changes.push(`Paid on ${dmy(p.paidOn)} → ${dmy(on)}`);
    if (route !== p.route) changes.push(`${WORD[p.route] ?? p.route} → ${WORD[route]}`);
    if (reference.trim() !== (p.reference ?? "")) changes.push(`Reference ${p.reference || "none"} → ${reference.trim() || "none"}`);
    if (bank.trim() !== (p.bank ?? "")) changes.push(`Bank ${p.bank || "none"} → ${bank.trim() || "none"}`);
    if (year !== (p.forYear ?? "")) changes.push(`For ${says(p.forYear ?? "")} → ${says(year)}`);
  }
  const unchanged = mode === "correct" && changes.length === 1 && Number(clean) === p.amount;

  return inWindow(
    <form action={mode === "reverse" ? reverse : correct} className="grid gap-[var(--space-2)]">
      <input type="hidden" name="id" value={p.id} />
      <input type="hidden" name="family" value={family} />
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="note" value={why} />
      {mode === "correct" ? (
        <>
          <input type="hidden" name="to_family" value={to} />
          <input type="hidden" name="amount" value={clean} />
          <input type="hidden" name="paid_on" value={on} />
          <input type="hidden" name="route" value={route} />
          <input type="hidden" name="reference" value={reference} />
          <input type="hidden" name="bank" value={bank} />
          <input type="hidden" name="for_year" value={year} />
        </>
      ) : null}
      {step === "review" ? (
        <>
          {mode === "reverse" ? (
            <p><strong>{rs(p.amount)} paid on {dmy(p.paidOn)} is reversed.</strong> The family&apos;s balance goes up by <span className="num">{rs(p.amount)}</span>.</p>
          ) : (
            <p className="grid gap-[var(--space-1)]">
              {changes.map((c) => <strong key={c} className="num">{c}</strong>)}
            </p>
          )}
          <p className={MUTED}>
            {p.receipt ? `Receipt ${p.receipt} ${p.receipt.includes(" and ") ? "are" : "is"} marked cancelled. ` : ""}
            {mode === "correct" ? "The old payment is reversed and the fixed one recorded, both with your reason and name." : "A reversing line is added with your reason and name; nothing is deleted."} · {why}
          </p>
          <div className="flex flex-wrap gap-[var(--space-2)]">
            {unchanged ? <span className={MUTED}>Nothing is different from the saved payment.</span> : <Button type="submit">{mode === "reverse" ? "Confirm reverse" : "Confirm correction"}</Button>}
            <Button type="button" variant="outline" onClick={() => setStep(mode)}>Back</Button>
          </div>
        </>
      ) : (
        <>
          {mode === "correct" ? (
            <>
              <label className="b-field">
                Family
                <select value={to} onChange={(e) => setTo(e.target.value)}>
                  {list.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </label>
              <label className="b-field">
                Amount (₹)
                <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
              </label>
              <label className="b-field">
                Paid on
                <input type="date" value={on} onChange={(e) => setOn(e.target.value)} />
              </label>
              <fieldset className="flex flex-wrap items-center gap-[var(--space-3)]">
                <legend className={MUTED}>Mode</legend>
                {(["transfer", "cheque", "cash"] as const).map((r) => (
                  <label key={r} className="flex items-center gap-[var(--space-1)]">
                    <input type="radio" name={`mode-${p.id}`} checked={route === r} onChange={() => setRoute(r)} />
                    {WORD[r]}
                  </label>
                ))}
              </fieldset>
              <label className="b-field">
                Reference (UTR, cheque or receipt no.)
                <input value={reference} onChange={(e) => setReference(e.target.value)} />
              </label>
              <label className="b-field">
                Bank (optional)
                <input value={bank} onChange={(e) => setBank(e.target.value)} />
              </label>
              <label className="b-field">
                What it is for
                <select value={year} onChange={(e) => setYear(e.target.value)}>
                  {forOptions(years, p.forYear).map(([v, words]) => <option key={v} value={v}>{words}</option>)}
                </select>
              </label>
            </>
          ) : null}
          <label className="b-field">
            Why (shown in the history)
            <input value={why} onChange={(e) => setWhy(e.target.value)} />
          </label>
          {said ? <p role="alert" className="text-[length:var(--text-label)] text-[var(--state-late)]">{said}</p> : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button type="button" onClick={review}>Review</Button>
            <Button type="button" variant="outline" onClick={() => setStep("choose")}>Back</Button>
          </div>
        </>
      )}
    </form>,
  );
}
