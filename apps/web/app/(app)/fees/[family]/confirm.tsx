"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { rs } from "@/lib/money-format";

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

/** A fee line reversed in place (ADR 0185, money edits behind a confirm): Reverse, then why, then a review of what the family owes after,
 *  then Confirm. Confirm submits to reverseCharge, which adds a reversing line with the reason and who; nothing is deleted or sent before. */
export function ReverseLine({ id, family, label, amount, owed, action }: { id: string; family: string; label: string; amount: number; owed: number; action: (form: FormData) => Promise<void> }) {
  const [step, setStep] = useState<"idle" | "edit" | "review">("idle");
  const [why, setWhy] = useState("");
  const [said, setSaid] = useState("");
  if (step === "idle") return <Button type="button" variant="outline" size="sm" onClick={() => setStep("edit")}>Reverse</Button>;
  const after = Math.round((owed - amount) * 100) / 100;
  return (
    <form action={action} className="grid gap-[var(--space-2)]">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="family" value={family} />
      <input type="hidden" name="note" value={why} />
      {step === "edit" ? (
        <>
          <label className="b-field">
            Why (shown in the history)
            <input value={why} onChange={(e) => setWhy(e.target.value)} />
          </label>
          {said ? <p role="alert" className="text-[length:var(--text-label)] text-[var(--state-late)]">{said}</p> : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button key="review" type="button" onClick={(e) => { e.preventDefault(); if (why.trim()) { setSaid(""); setStep("review"); } else setSaid("Say why: it is shown in the history."); }}>Review</Button>
            <Button type="button" variant="outline" onClick={() => setStep("idle")}>Cancel</Button>
          </div>
        </>
      ) : (
        <>
          <p><strong className="num">{label}, {rs(Math.abs(amount))}, is reversed.</strong></p>
          <p className={MUTED}>
            {after < 0 ? <>The family has <span className="num">{rs(-after)}</span> credit after</> : <>The family owes <span className="num">{rs(after)}</span> after</>} · a reversing line is added with your reason and name; nothing is deleted · {why}
          </p>
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button key="confirm" type="submit">Confirm reverse</Button>
            <Button type="button" variant="outline" onClick={() => setStep("edit")}>Back</Button>
          </div>
        </>
      )}
    </form>
  );
}

/** A cheque marked cleared (no money moves) or bounced. A bounce puts the amount back on the balance, so it is reviewed and confirmed first. */
export function ChequeMark({ id, family, amount, action }: { id: string; family: string; amount: number; action: (form: FormData) => Promise<void> }) {
  const [review, setReview] = useState(false);
  return (
    <form action={action} className="flex flex-wrap items-center gap-[var(--space-2)]">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="family" value={family} />
      {review ? (
        <>
          <span><strong className="num">{rs(amount)}</strong> goes back on the family&apos;s balance.</span>
          <Button key="confirm" type="submit" name="event" value="bounced">Confirm bounced</Button>
          <Button key="back" type="button" variant="outline" onClick={() => setReview(false)}>Back</Button>
        </>
      ) : (
        <>
          <Button key="cleared" type="submit" variant="outline" size="sm" name="event" value="cleared">Cleared</Button>
          {/* its own key and no default: the click must not land on the Confirm button that replaces it and submit (a bounce before Confirm) */}
          <Button key="bounced" type="button" variant="outline" size="sm" onClick={(e) => { e.preventDefault(); setReview(true); }}>Bounced</Button>
        </>
      )}
    </form>
  );
}
