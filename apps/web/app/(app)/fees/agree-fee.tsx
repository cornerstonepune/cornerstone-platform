"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { rs } from "@/lib/money-format";

export type FeeLine = { label: string; dueOn: string; amount: number };
type Row = { label: string; dueOn: string; amount: string };

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
const ROWS = "grid grid-cols-[minmax(0,2fr)_auto_minmax(0,1fr)_auto] items-center gap-x-[var(--space-2)]";
const cents = (n: number) => Math.round(n * 100) / 100;
const num = (s: string) => Number(s.replace(/[,\s]/g, ""));
const okAmount = (s: string) => /^\d{1,8}(\.\d{1,2})?$/.test(s.replace(/[,\s]/g, "")) && num(s) > 0;
const dmy = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** A child's agreed fee for a year and its own instalments (ADR 0228): Set agreed fee, then the agreed fee, why, and the instalments still
 *  to come (add, remove, rename, re-date, change, or share what is left evenly), then a review (school's fee → agreed fee, the concession,
 *  the new instalments), then Confirm. Lines already due are shown and stay as they are; they count towards the agreed fee. Nothing is
 *  sent before Confirm; the database checks every rule again (public.fee_agree). */
export function AgreeFee({ family, child, name, year, from, schoolFee, current, due, future, action }: {
  family: string; child: string; name: string; year: string; from: string; schoolFee: number; current: number;
  due: FeeLine[]; future: FeeLine[]; action: (form: FormData) => Promise<void>;
}) {
  const [step, setStep] = useState<"idle" | "edit" | "review">("idle");
  const [agreed, setAgreed] = useState(String(current));
  const [why, setWhy] = useState("");
  const [rows, setRows] = useState<Row[]>(future.map((l) => ({ label: l.label, dueOn: l.dueOn, amount: String(l.amount) })));
  const [said, setSaid] = useState("");
  const kept = cents(due.reduce((t, l) => t + l.amount, 0));
  const target = okAmount(agreed) ? num(agreed) : 0;
  const total = cents(kept + rows.reduce((t, r) => t + (okAmount(r.amount) ? num(r.amount) : 0), 0));
  const gap = cents(target - total);
  const concession = cents(schoolFee - target);
  const set = (i: number, k: keyof Row, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const nth = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"} instalment`;
  const add = () => setRows([...rows, { label: nth(rows.length + 1), dueOn: "", amount: "" }]);
  // what is left after the lines already due, shared over the instalments to come: whole rupees, the last one takes the rest
  const split = () => {
    if (!rows.length || target <= kept) return;
    const each = Math.floor((target - kept) / rows.length);
    setRows(rows.map((r, i) => ({ ...r, amount: String(i === rows.length - 1 ? cents(target - kept - each * (rows.length - 1)) : each) })));
  };
  const review = () => {
    if (!okAmount(agreed)) return setSaid("The agreed fee must be a number above 0, with at most 2 decimals.");
    if (!why.trim()) return setSaid("Say why: it is kept in the history (a parent never sees it).");
    if (rows.some((r) => !r.label.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(r.dueOn) || !okAmount(r.amount))) return setSaid("Each instalment needs a name, a date and an amount above 0.");
    if (gap !== 0) return setSaid(`The instalments add up to ${rs(total)}, not the agreed ${rs(target)}.`);
    setSaid("");
    setStep("review");
  };
  if (step === "idle")
    return (
      <div>
        <ActionButton kind="sign" small type="button" onClick={() => setStep("edit")}>
          {current !== schoolFee ? "Change agreed fee" : "Set agreed fee"}
        </ActionButton>
      </div>
    );
  const lines = JSON.stringify(rows.map((r) => ({ label: r.label.trim(), due_on: r.dueOn, amount: r.amount.replace(/[,\s]/g, "") })));
  return (
    <form action={action} aria-label={`${name}'s agreed fee for ${year}`} className="grid gap-[var(--space-2)] rounded-[var(--radius-card)] border border-[var(--line)] p-[var(--space-3)]">
      <input type="hidden" name="family" value={family} />
      <input type="hidden" name="child" value={child} />
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="agreed" value={agreed} />
      <input type="hidden" name="note" value={why} />
      <input type="hidden" name="lines" value={lines} />
      {step === "edit" ? (
        <>
          <div className="flex flex-wrap items-end gap-[var(--space-3)]">
            <label className="b-field">
              Agreed fee for {year}
              <input value={agreed} onChange={(e) => setAgreed(e.target.value)} inputMode="decimal" className="num text-right" />
            </label>
            <label className="b-field flex-1">
              Why (kept in the history, never shown to the parent)
              <input value={why} onChange={(e) => setWhy(e.target.value)} />
            </label>
          </div>
          <p className={MUTED}>
            School&apos;s fee <span className="num">{rs(schoolFee)}</span>
            {target ? <> · {concession >= 0 ? "concession" : "above the school's fee by"} <span className="num">{rs(Math.abs(concession))}</span></> : null}
          </p>
          {/* the instalments, one row each: those already due are shown as they stay; the ones to come are edited in place */}
          <ul aria-label="Instalments" className="grid gap-[var(--space-1)]">
            <li aria-hidden="true" className={`${ROWS} ${MUTED} font-semibold`}><span>Instalment</span><span>Due on</span><span className="text-right">Amount</span><span /></li>
            {due.map((l, i) => (
              <li key={`due${i}`} className={ROWS}>
                <span>{l.label}</span>
                <span className="num whitespace-nowrap">{dmy(l.dueOn)}</span>
                <span className="num text-right">{rs(l.amount)}</span>
                <span className={MUTED}>Already due: stays</span>
              </li>
            ))}
            {rows.map((r, i) => (
              <li key={i} className={ROWS}>
                <span className="b-field"><input aria-label={`Instalment ${due.length + i + 1} name`} value={r.label} onChange={(e) => set(i, "label", e.target.value)} /></span>
                <span className="b-field"><input aria-label={`Instalment ${due.length + i + 1} due on`} type="date" value={r.dueOn} onChange={(e) => set(i, "dueOn", e.target.value)} /></span>
                <span className="b-field"><input aria-label={`Instalment ${due.length + i + 1} amount`} inputMode="decimal" className="num text-right" value={r.amount} onChange={(e) => set(i, "amount", e.target.value)} /></span>
                <span><Button type="button" variant="outline" size="sm" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</Button></span>
              </li>
            ))}
            <li className={`${ROWS} border-t border-[var(--line)] pt-[var(--space-1)]`}><strong>Total</strong><span /><strong className="num text-right">{rs(total)}</strong><span /></li>
          </ul>
          <div className="flex flex-wrap items-center gap-[var(--space-2)]">
            <ActionButton kind="make" small type="button" onClick={add}>Add instalment</ActionButton>
            <Button type="button" variant="outline" size="sm" onClick={split} disabled={!rows.length || target <= kept}>Split the rest evenly</Button>
            <span role="status" className={gap === 0 && target ? "text-[length:var(--text-label)] font-semibold text-[var(--state-ok)]" : MUTED}>
              {!target ? "Type the agreed fee." : gap === 0 ? "The instalments add up to the agreed fee." : gap > 0 ? `${rs(gap)} still to place.` : `${rs(-gap)} over the agreed fee.`}
            </span>
          </div>
          {said ? <p role="alert" className="text-[length:var(--text-label)] text-[var(--state-late)]">{said}</p> : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button type="button" onClick={review}>Review change</Button>
            <Button type="button" variant="outline" onClick={() => { setStep("idle"); setSaid(""); }}>Cancel</Button>
          </div>
        </>
      ) : (
        <>
          <p><strong className="num">{rs(current)} → {rs(target)}</strong> for {name}&apos;s {year}</p>
          <p className={MUTED}>
            School&apos;s fee <span className="num">{rs(schoolFee)}</span> · {concession >= 0 ? "concession" : "above the school's fee by"} <span className="num">{rs(Math.abs(concession))}</span> · {why}
          </p>
          <ul aria-label="New instalments" className="grid gap-[var(--space-1)]">
            {[...due, ...rows.map((r) => ({ label: r.label, dueOn: r.dueOn, amount: num(r.amount) }))].map((l, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-[var(--space-2)]">
                <span>{l.label}<span className={`${MUTED} block`}>{dmy(l.dueOn)}{i < due.length ? " · already due, stays" : ""}</span></span>
                <span className="num">{rs(l.amount)}</span>
              </li>
            ))}
          </ul>
          <p className={MUTED}>The parent sees the school&apos;s fee, the concession, the agreed fee and these dates; never the reason. The sibling benefit is not added on top. Reminders and the pay link follow these dates.</p>
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button type="submit">Confirm agreed fee</Button>
            <Button type="button" variant="outline" onClick={() => setStep("edit")}>Back</Button>
          </div>
        </>
      )}
    </form>
  );
}
