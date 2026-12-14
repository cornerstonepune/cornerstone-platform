"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/dialog";
import { rs } from "@/lib/money-format";

/** One fee line changed in place (ADR 0185): Change, then the new amount and why, then a review of old → new, the difference and what the family owes after, then Confirm.
 *  The editing opens in the kit Dialog, so a row keeps a small Change button (Nimish 14 Dec: no full-width buttons).
 *  Confirm submits to the correctCharge action, which reverses the line and adds the new one with the reason and who. Nothing is sent before Confirm. */
export function ChangeLine({ id, family, from, amount, owed, label, action }: { id: string; family: string; from: string; amount: number; owed: number; label: string; action: (form: FormData) => Promise<void> }) {
  const [step, setStep] = useState<"idle" | "edit" | "review">("idle");
  const [next, setNext] = useState("");
  const [why, setWhy] = useState("");
  const [said, setSaid] = useState("");
  const clean = next.replace(/[,\s]/g, "");
  const to = Number(clean);
  const review = () => {
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(clean) || to <= 0) return setSaid("The new amount must be a number above 0, with at most 2 decimals.");
    if (!why.trim()) return setSaid("Say why: it is shown in the history.");
    setSaid("");
    setStep("review");
  };
  const diff = Math.round((to - amount) * 100) / 100;
  return (
    <>
    <Button type="button" variant="outline" size="sm" onClick={() => setStep("edit")}>Change</Button>
    <Dialog open={step !== "idle"} onClose={() => setStep("idle")} title={`Change ${label}`}>
    <form action={action} className="grid gap-[var(--space-2)]">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="family" value={family} />
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="amount" value={next} />
      <input type="hidden" name="note" value={why} />
      {step === "edit" ? (
        <>
          <label className="b-field">
            New amount
            <input value={next} onChange={(e) => setNext(e.target.value)} inputMode="decimal" />
          </label>
          <label className="b-field">
            Why (shown in the history)
            <input value={why} onChange={(e) => setWhy(e.target.value)} />
          </label>
          {said ? <p role="alert" className="text-[length:var(--text-label)] text-[var(--state-late)]">{said}</p> : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button type="button" onClick={review}>Review change</Button>
            <Button type="button" variant="outline" onClick={() => setStep("idle")}>Cancel</Button>
          </div>
        </>
      ) : (
        <>
          <p><strong className="num">{rs(amount)} → {rs(to)}</strong></p>
          {diff === 0 ? (
            <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">That is the amount already charged.</p>
          ) : (
            <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">
              {rs(Math.abs(diff))} {diff < 0 ? "less" : "more"} · {owed + diff < 0 ? <>the family has <span className="num">{rs(-(owed + diff))}</span> credit after</> : <>the family owes <span className="num">{rs(owed + diff)}</span> after</>} · {why}
            </p>
          )}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            {diff === 0 ? null : <Button type="submit">Confirm change</Button>}
            <Button type="button" variant="outline" onClick={() => setStep("edit")}>Back</Button>
          </div>
        </>
      )}
    </form>
    </Dialog>
    </>
  );
}
