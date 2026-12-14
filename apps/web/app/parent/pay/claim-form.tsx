"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Notice } from "@/components/parts";
import { ActionButton } from "@/components/ui/action";
import { readBill } from "@/lib/bill-file";
import { rupees } from "@/lib/money-format";
import { claimPayment, type ClaimSaid } from "./actions";

const MOST = 5 * 2 ** 20; // a photo the browser makes smaller may start this large; a PDF must be under 2.5 MB (ADR 0169 item 4)

/** "After you pay" (SO-care frame 6): the amount, the day, the reference and one screenshot, sent to the office. The claim
 *  moves no balance; the lines read "Checking" once it is sent. */
export function ClaimForm({ due, today, token }: { due: number; today: string; token?: string }) {
  const router = useRouter();
  const [amount, setAmount] = useState(String(due));
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [round, setRound] = useState(0); // a new file box after each send, so it never shows a file that is no longer chosen
  const [said, setSaid] = useState<ClaimSaid | null>(null);
  const [pending, send] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return setSaid({ error: "Not sent. Choose the screenshot of your payment." });
    if (file.size > MOST) return setSaid({ error: "Not sent. The screenshot must be under 5 MB." });
    send(async () => {
      try {
        const got = await readBill(file, "Take a screenshot of the payment instead.");
        if ("error" in got) return setSaid({ error: `Not sent. ${got.error}` });
        const result = await claimPayment({ amount, paid_on: paidOn, reference, screenshot: { b64: got.b64, ext: got.ext } }, token);
        setSaid(result);
        if ("sent" in result) {
          setFile(null);
          setRound((n) => n + 1);
          setReference("");
          router.refresh();
        }
      } catch {
        setSaid({ error: "Not sent. Something went wrong. Try again, or message the school on WhatsApp." });
      }
    });
  };

  return (
    <>
      {said && "error" in said ? (
        <Notice tone="terracotta" alert>
          {said.error}
        </Notice>
      ) : null}
      {said && "sent" in said ? (
        <Notice tone="neem">
          {`Sent. ${rupees(said.sent.amount).replace(/\.00$/, "")}, ref ${said.sent.reference}. The office will check it against the bank.`}
          {said.kept ? "" : " The screenshot did not reach the office; they will check by the reference."}
        </Notice>
      ) : null}
      <form onSubmit={submit} noValidate className="b-form" data-claim-form>
        <div className="grid grid-cols-2 gap-[var(--space-3)]">
          <div className="b-field min-w-0">
            <label htmlFor="pay-amount">Amount you paid</label>
            <input id="pay-amount" className="w-full min-w-0" name="amount" type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="b-field min-w-0">
            <label htmlFor="pay-date">Date</label>
            <input id="pay-date" className="w-full min-w-0" name="paid_on" type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} />
          </div>
        </div>
        <div className="b-field">
          <label htmlFor="pay-ref">UPI or bank reference (12 digits on the receipt)</label>
          <input id="pay-ref" name="reference" value={reference} maxLength={40} autoComplete="off" onChange={(e) => setReference(e.target.value)} />
        </div>
        <div className="b-field">
          <label htmlFor="pay-shot">Screenshot</label>
          <input key={round} id="pay-shot" name="screenshot" type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <p className="b-muted b-label">a screenshot or photo; a PDF under 2.5 MB</p>
        </div>
        <div>
          <ActionButton kind="send" primary disabled={pending}>
            Send to the office
          </ActionButton>
        </div>
      </form>
    </>
  );
}
