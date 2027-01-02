"use client";

import { useState } from "react";
import type { Owing } from "@/app/(app)/fees/family-fees";
import { invoiceHref } from "@/app/(app)/fees/invoice";
import { addCharge } from "@/app/(app)/fees/transport/actions";
import { Dialog } from "@/components/dialog";
import { ActionAnchor, ActionButton } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { COVERS, COVERS_WORDS, coversOf, type Covers } from "@/lib/fee-services";
import { rs } from "@/lib/money-format";
import { dateWords } from "@/lib/week";

const sum = (ls: readonly Owing[]) => Math.round(ls.reduce((t, l) => t + l.left * 100, 0)) / 100;
/** Raise an invoice (ADR 0335; Nimish, 2 Jan: "for any parent, the capability to raise an invoice"): what it is for and up to which day, the lines that
 *  puts on it, and the parent it goes to. Something the family is not charged for yet is added here first. A payment clears the oldest charge first, so an
 *  invoice always asks for everything up to its day, never for one line picked out of the middle. `at`: a line just added; the window opens on its day. */
export function InvoiceWindow({ family, title, owing, today, to, held, kids, year, from, at }: {
  family: string; title: string; owing: readonly Owing[]; today: string; /** the parents with a number on record, in the order the engine numbers them */ to: readonly { id: string; first: string }[];
  held: boolean; kids: readonly { id: string; first: string }[]; /** the fee year something new is charged to */ year: string; from: string; at?: string;
}) {
  const [open, setOpen] = useState(Boolean(at));
  const three = COVERS.filter((c) => owing.some((l) => coversOf(l.service) === c));
  const [covers, setCovers] = useState<Covers | null>(null);
  const [picked, setPicked] = useState(at);
  const [adding, setAdding] = useState(false);
  const mine = owing.filter((l) => !covers || coversOf(l.service) === covers);
  // what is due by today is one choice, then each day something more falls due
  const days = [...new Set(mine.map((l) => (l.due > today ? l.due : today)))].sort();
  const upto = days.find((d) => d === picked) ?? days[0];
  const lines = mine.filter((l) => l.due <= (upto ?? today));
  const several = new Set(owing.map((l) => l.child)).size > 1;
  const add = adding || !owing.length;
  return (
    <>
      <ActionButton type="button" kind="make" onClick={() => setOpen(true)}>Raise an invoice</ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Invoice to the ${title}`}>
        {at && !owing.some((l) => l.due === at) ? <p className="m-0 mb-[var(--space-3)]">What you just added is paid from money this family paid ahead, so their next fee goes up by that much.</p> : null}
        {owing.length ? (
          <div className="grid gap-[var(--space-3)]">
            {three.length > 1 ? (
              <fieldset className="grid gap-[var(--space-1)]">
                <legend className="font-semibold">For</legend>
                <span className="flex flex-wrap gap-x-[var(--space-4)] gap-y-[var(--space-1)]">
                  {[null, ...three].map((c) => (
                    <label key={c ?? "all"} className="flex items-center gap-[var(--space-2)]">
                      <input type="radio" name="for" checked={covers === c} onChange={() => setCovers(c)} /> {c ? COVERS_WORDS[c] : "Everything"}
                    </label>
                  ))}
                </span>
              </fieldset>
            ) : null}
            {days.length > 1 ? (
              <fieldset className="grid gap-[var(--space-1)]">
                <legend className="font-semibold">Up to</legend>
                {days.map((d) => (
                  <label key={d} className="flex items-center gap-[var(--space-2)]">
                    <input type="radio" name="upto" checked={d === upto} onChange={() => setPicked(d)} />
                    <span className="flex-1">{d === today ? "What is due now" : <>What falls due by <span className="whitespace-nowrap">{dateWords(d)}</span></>}</span>
                    <span className="num">{rs(sum(mine.filter((l) => l.due <= d)))}</span>
                  </label>
                ))}
              </fieldset>
            ) : null}
            <section aria-label="On the invoice" className="grid gap-[var(--space-1)]">
              <h3 className="m-0 font-semibold">On the invoice</h3>
              <ul className="m-0 grid list-none p-0">
                {lines.map((l) => (
                  <li key={l.id} className="flex gap-[var(--space-3)] border-t border-[var(--line)] py-[var(--space-1)]">
                    <span className="flex-1">{several && l.child ? `${l.child}: ` : ""}{l.label} <span className="whitespace-nowrap text-[var(--ink-muted)]">due {dateWords(l.due)}</span></span>
                    <span className="num">{rs(l.left)}</span>
                  </li>
                ))}
                <li className="flex gap-[var(--space-3)] border-t border-[var(--line)] py-[var(--space-1)] font-semibold"><span className="flex-1">To pay</span><span className="num">{rs(sum(lines))}</span></li>
              </ul>
            </section>
            {held ? <p className="m-0">This family&apos;s fees need a check first. It is under Open now.</p> : !to.length ? <p className="m-0">No parent has a phone number on record.</p> : (
              <span className="flex flex-wrap gap-[var(--space-2)]">
                {to.map((p, i) => <ActionAnchor key={p.id} kind="send" icon="whatsapp" primary={i === 0} href={invoiceHref(family, i, upto, covers)} target="_blank" rel="noopener" onClick={() => setOpen(false)} aria-label={`Send invoice to ${p.first}`}>{i === 0 ? `Send invoice to ${p.first}` : `To ${p.first}`}</ActionAnchor>)}
              </span>
            )}
          </div>
        ) : null}
        {add && kids.length ? (
          <form action={addCharge} className="mt-[var(--space-4)] grid gap-[var(--space-2)]" aria-label="Something new">
            <h3 className="m-0 font-semibold">Something new</h3>
            <input type="hidden" name="type" value="other" /><input type="hidden" name="year" value={year} /><input type="hidden" name="from" value={from} /><input type="hidden" name="invoice" value="1" />
            {kids.length > 1 ? <label className="b-field">For<select name="child" required>{kids.map((k) => <option key={k.id} value={k.id}>{k.first}</option>)}</select></label> : <input type="hidden" name="child" value={kids[0].id} />}
            <label className="b-field">What it is for<input name="label" required maxLength={80} placeholder="Picnic, 20 January" /></label>
            <label className="b-field">Amount (₹)<input name="amount" inputMode="decimal" required /></label>
            <label className="b-field">Pay by<input name="due_on" type="date" min={today} defaultValue={today} required /></label>
            <div><ActionButton kind="make" primary={!owing.length}>Add it to the invoice</ActionButton></div>
          </form>
        ) : kids.length ? <div className="mt-[var(--space-3)]"><Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>Add something new</Button></div> : null}
      </Dialog>
    </>
  );
}
