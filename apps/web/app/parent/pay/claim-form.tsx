"use client";

import { FileDrop } from "@/components/drop-zone";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Notice } from "@/components/parts";
import { ActionButton } from "@/components/ui/action";
import { readBill, type Bill } from "@/lib/bill-file";
import { COVERS_WORDS, type Covers } from "@/lib/fee-services";
import { rs } from "@/lib/money-format";
import { claimPayment, readScreenshot, type ClaimSaid } from "./actions";

const MOST = 5 * 2 ** 20; // a photo the browser makes smaller may start this large; a PDF must be under 2.5 MB (ADR 0169 item 4)

/** "After you pay, send the screenshot" (SO-care frame 6): the amount, the day, the reference and one screenshot, sent to the office. The claim
 *  moves no balance. `parts`: what is owed of each of school fees, transport, and daycare and clubs; when there
 *  are two or more, the parent says which this payment is for (ADR 0296). The lines read "Checking" once it is sent.
 *  `waiting`: the words for a payment already sent that the office has not checked yet. */
export function ClaimForm({ due, parts, today, token, waiting }: { due: number; parts: { covers: Covers; amount: number }[]; today: string; token?: string; waiting?: string }) {
  const router = useRouter();
  const [amount, setAmount] = useState(due > 0 ? String(due) : "");
  const [covers, setCovers] = useState<Covers | "all" | null>(null);
  const mixed = parts.length > 1;
  // "all of it" is the choices above it added up: daycare can be what is coming while school fees are what is due (30 Dec: it read less than its parts)
  const all = Math.round(parts.reduce((sum, p) => sum + p.amount * 100, 0)) / 100;
  const of = (k: Covers | "all" | null) => parts.find((p) => p.covers === k)?.amount ?? (k === "all" ? all : due);
  const asked = of(covers); // the amount shown until the parent or the screenshot says another
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [round, setRound] = useState(0); // a new file box after each send, so it never shows a file that is no longer chosen
  const [said, setSaid] = useState<ClaimSaid | null>(null);
  const [pending, send] = useTransition();
  const [reading, setReading] = useState(false); // the screenshot is being read (ADR 0232)
  const [filled, setFilled] = useState(false); // something was filled in from the screenshot
  const bill = useRef<Bill | { error: string } | null>(null); // the picked file made ready once, kept for sending
  const typed = useRef({ amount: false, paid_on: false, reference: false }); // fields the parent has edited: never overwritten
  const filledBy = useRef({ amount: false, paid_on: false, reference: false }); // fields the last reading filled in
  const picked = useRef(0); // which pick a reading belongs to, so an older one cannot fill in after a newer pick

  const pick = async (next: File | null) => {
    const mine = ++picked.current;
    setFile(next);
    bill.current = null;
    // clear what the last reading filled in (not what the parent typed), and hide the note
    if (filledBy.current.amount) setAmount(asked > 0 ? String(asked) : "");
    if (filledBy.current.paid_on) setPaidOn(today);
    if (filledBy.current.reference) setReference("");
    filledBy.current = { amount: false, paid_on: false, reference: false };
    setFilled(false);
    if (!next || next.size > MOST) return setReading(false);
    setReading(true);
    try {
      const got = await readBill(next, "Take a screenshot of the payment instead.");
      if (mine !== picked.current) return;
      bill.current = got;
      if ("error" in got) return;
      const read = await readScreenshot({ b64: got.b64, ext: got.ext }, token);
      if (mine !== picked.current) return;
      let any = false;
      if (read.amount && !typed.current.amount) {
        setAmount(read.amount);
        filledBy.current.amount = true;
        any = true;
      }
      if (read.paid_on && !typed.current.paid_on && read.paid_on <= today) {
        setPaidOn(read.paid_on);
        filledBy.current.paid_on = true;
        any = true;
      }
      if (read.reference && !typed.current.reference) {
        setReference(read.reference);
        filledBy.current.reference = true;
        any = true;
      }
      setFilled(any);
    } catch {
      // nothing read: the parent types it, as before
    } finally {
      if (mine === picked.current) setReading(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mixed && !covers) return setSaid({ error: "Not sent. Choose what this payment is for." });
    if (!file) return setSaid({ error: "Not sent. Choose the screenshot of your payment." });
    if (file.size > MOST) return setSaid({ error: "Not sent. The screenshot must be under 5 MB." });
    send(async () => {
      try {
        const got = bill.current ?? (await readBill(file, "Take a screenshot of the payment instead."));
        if ("error" in got) return setSaid({ error: `Not sent. ${got.error}` });
        const result = await claimPayment({ covers, amount, paid_on: paidOn, reference, screenshot: { b64: got.b64, ext: got.ext } }, token);
        setSaid(result);
        if ("sent" in result) {
          setFile(null);
          setRound((n) => n + 1);
          setReference("");
          bill.current = null;
          typed.current = { amount: false, paid_on: false, reference: false };
          filledBy.current = { amount: false, paid_on: false, reference: false };
          setFilled(false);
          router.refresh();
        }
      } catch {
        setSaid({ error: "Not sent. Something went wrong. Try again, or message the school on WhatsApp." });
      }
    });
  };

  return (
    <>
      {waiting && !said ? <Notice tone="neem">{waiting}</Notice> : null}
      {said && "error" in said ? (
        <Notice tone="terracotta" alert>
          {said.error}
        </Notice>
      ) : null}
      {said && "sent" in said ? (
        <Notice tone="neem">
          {`Sent. ${rs(said.sent.amount)}, ref ${said.sent.reference}. The office will check it against the bank. Your receipt then shows on your family's page.`}
          {said.kept ? "" : " The screenshot did not reach the office; they will check by the reference."}
        </Notice>
      ) : null}
      <form onSubmit={submit} noValidate className="b-form grid-cols-1" data-claim-form>
        {mixed ? (
          <fieldset className="grid gap-[var(--space-1)]">
            <legend>What is this payment for?</legend>
            {[...parts.map((p) => [p.covers, `${COVERS_WORDS[p.covers]}, ${rs(p.amount)}`] as const), ["all", `All of it, ${rs(all)}`] as const].map(([k, words]) => (
              <label key={k} className="flex min-h-11 items-center gap-[var(--space-2)]">
                <input
                  type="radio"
                  name="covers"
                  value={k}
                  checked={covers === k}
                  onChange={() => {
                    setCovers(k);
                    if (!typed.current.amount && !filledBy.current.amount) setAmount(String(of(k)));
                  }}
                />
                {words}
              </label>
            ))}
          </fieldset>
        ) : null}
        <div className="b-field min-w-0">
          <FileDrop key={round} id="pay-shot" name="screenshot" label="Screenshot" hint="A photo, or a PDF under 2.5 MB" accept="image/*,application/pdf" onFile={(f) => void pick(f)} />
          {reading ? (
            <p className="b-muted b-label" role="status">
              Reading your screenshot…
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-[var(--space-3)]">
          <div className="b-field min-w-0">
            <label htmlFor="pay-amount">Amount you paid</label>
            <input id="pay-amount" className="w-full min-w-0" name="amount" type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => ((typed.current.amount = true), (filledBy.current.amount = false), setAmount(e.target.value))} />
          </div>
          <div className="b-field min-w-0">
            <label htmlFor="pay-date">Date</label>
            <input id="pay-date" className="w-full min-w-0" name="paid_on" type="date" value={paidOn} max={today} onChange={(e) => ((typed.current.paid_on = true), (filledBy.current.paid_on = false), setPaidOn(e.target.value))} />
          </div>
        </div>
        <div className="b-field min-w-0">
          <label htmlFor="pay-ref">UTR / transaction number</label>
          <input id="pay-ref" className="w-full min-w-0" name="reference" value={reference} maxLength={40} autoComplete="off" onChange={(e) => ((typed.current.reference = true), (filledBy.current.reference = false), setReference(e.target.value))} />
        </div>
        {filled ? <p className="b-muted b-label">Filled in from your screenshot. Check it.</p> : null}
        <div>
          <ActionButton kind="send" primary disabled={pending || reading}>
            Send to the office
          </ActionButton>
        </div>
      </form>
    </>
  );
}
