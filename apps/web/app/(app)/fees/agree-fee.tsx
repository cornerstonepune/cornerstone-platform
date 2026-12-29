"use client";

import { DAY_MONTH, dashed } from "@/lib/week";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { Card } from "@/components/cards";
import { Dialog } from "@/components/dialog";
import { StatusChip } from "@/components/status-chip";
import { rs } from "@/lib/money-format";

export type FeeLine = { label: string; dueOn: string; amount: number };
// pinned: an amount someone typed; the rows not pinned share what is left of the agreed fee (Nimish 16 Dec: "spread the payments")
type Row = { label: string; dueOn: string; amount: string; pinned: boolean };

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";
// fixed widths for date, amount, tag and remove (Nimish 16 Dec: amounts went behind Remove when the columns were auto)
const ROWS = "grid grid-cols-[minmax(0,1fr)_10rem_9rem_7rem_2.75rem] items-center gap-x-[var(--space-2)]";
const TAG = "justify-self-start whitespace-nowrap rounded-[var(--radius-pill)] px-[var(--space-2)] text-[length:var(--text-caption)]";
const cents = (n: number) => Math.round(n * 100) / 100;
const num = (s: string) => Number(s.replace(/[,\s]/g, ""));
const okAmount = (s: string) => /^\d{1,8}(\.\d{1,2})?$/.test(s.replace(/[,\s]/g, "")) && num(s) > 0;
const dmy = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).replace(DAY_MONTH, dashed);
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const nth = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"} instalment`;

/** What is left of `target` after the kept lines and the typed amounts, shared over the rows nobody typed: whole rupees, the last one
 *  takes the rest. Nothing left (or less): those rows are emptied, and the footer says by how much the plan is over. */
function spread(rows: Row[], target: number, kept: number): Row[] {
  const free = rows.filter((r) => !r.pinned);
  if (!free.length || !target) return rows;
  const rest = cents(target - kept - rows.filter((r) => r.pinned).reduce((t, r) => t + (okAmount(r.amount) ? num(r.amount) : 0), 0));
  const each = rest > 0 ? Math.floor(rest / free.length) : 0;
  let seen = 0;
  return rows.map((r) => {
    if (r.pinned) return r;
    seen += 1;
    if (rest <= 0) return { ...r, amount: "" };
    return { ...r, amount: String(seen === free.length ? cents(rest - each * (free.length - 1)) : each) };
  });
}

/** A child's fee plan for a year (ADR 0228, redrawn 16 Dec): Set agreed fee opens a window with the year's lines in one list. One-time
 *  fees and lines already due stay as they are, coloured by state (paid green, overdue red); the instalments to come are edited in
 *  place: type an amount and it is "you set", and the others share what is left ("spread"); add or remove one, or go back to the
 *  school's plan. One Save sends it; the database checks every rule again (public.fee_agree). The parent's view is shown beside it. */
export function AgreeFee({ family, child, name, year, from, schoolFee, current, due, future, oneTime, overdue, today, action }: {
  family: string; child: string; name: string; year: string; from: string; schoolFee: number; current: number;
  due: FeeLine[]; future: FeeLine[]; oneTime: FeeLine[]; overdue: boolean; today: string; action: (form: FormData) => Promise<void>;
}) {
  const start = future.map((l) => ({ label: l.label, dueOn: l.dueOn, amount: String(l.amount), pinned: false }));
  const [open, setOpen] = useState(false);
  const [agreed, setAgreed] = useState(String(current));
  const [why, setWhy] = useState("");
  const [rows, setRows] = useState<Row[]>(start);
  const [moved, setMoved] = useState(false);
  const [said, setSaid] = useState("");
  const kept = cents(due.reduce((t, l) => t + l.amount, 0));
  const target = okAmount(agreed) ? num(agreed) : 0;
  const total = cents(kept + rows.reduce((t, r) => t + (okAmount(r.amount) ? num(r.amount) : 0), 0));
  const gap = cents(target - total);
  const concession = cents(schoolFee - target);
  const once = cents(oneTime.reduce((t, l) => t + l.amount, 0));
  // rows in date order (no date yet last); a row still called "Nth instalment" is renumbered to its place, after the kept ones so named
  const AUTO = /^\d+(st|nd|rd|th) instalment$/;
  const first = due.filter((l) => AUTO.test(l.label)).length;
  const order = (next: Row[]) =>
    [...next].sort((x, y) => (x.dueOn || "9").localeCompare(y.dueOn || "9")).map((r, i) => (AUTO.test(r.label) ? { ...r, label: nth(first + i + 1) } : r));
  const redo = (next: Row[], fee = target) => {
    setMoved(true);
    setRows(spread(order(next), fee, kept));
  };
  const set = (i: number, k: "label" | "dueOn", v: string) => {
    const next = rows.map((r, j) => (j === i ? { ...r, [k]: v } : r));
    setRows(k === "dueOn" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? order(next) : next);
  };
  const type = (i: number, v: string) => redo(rows.map((r, j) => (j === i ? { ...r, amount: v, pinned: v.trim() !== "" } : r)));
  const reset = () => {
    setAgreed(String(current));
    setRows(start);
    setMoved(false);
    setSaid("");
  };
  const check = () => {
    if (!okAmount(agreed)) return "The annual fee must be a number above 0, with at most 2 decimals.";
    if (!why.trim()) return "Say why: it is kept in the history (a parent never sees it).";
    if (rows.some((r) => !r.label.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(r.dueOn) || !okAmount(r.amount))) return "Each instalment needs a name, a date and an amount above 0.";
    if (rows.some((r) => r.dueOn <= today)) return "A new instalment is due after today.";
    if (gap !== 0) return `The instalments add up to ${rs(total)}, not the annual fee of ${rs(target)}.`;
    return "";
  };
  const save = (e: FormEvent<HTMLFormElement>) => {
    const bad = check();
    setSaid(bad);
    if (bad) e.preventDefault();
  };
  // a line's state: one already due is paid unless the family has something overdue; one due within 15 days is "due soon"
  const state = (dueOn: string) =>
    dueOn <= today ? <StatusChip compact state={overdue ? "feeOverdue" : "feePaid"} words={overdue ? "Overdue" : "Paid"} />
      : days(today, dueOn) <= 15 ? <StatusChip compact state="feeSoon" /> : null;
  const tag = (r: Row) =>
    r.pinned ? <span className={`${TAG} bg-[var(--action-soft)] text-[var(--action-soft-ink)]`}>you set</span>
      : moved ? <span className={`${TAG} bg-[var(--state-wait-bg)] text-[var(--state-wait)]`}>spread</span>
        : <span className={`${TAG} bg-[var(--surface)] text-[var(--ink-muted)]`}>plan</span>;
  const lines = JSON.stringify(rows.map((r) => ({ label: r.label.trim(), due_on: r.dueOn, amount: r.amount.replace(/[,\s]/g, "") })));
  const seen = [...oneTime, ...due, ...rows.map((r) => ({ label: r.label, dueOn: r.dueOn, amount: okAmount(r.amount) ? num(r.amount) : 0 }))]
    .sort((x, y) => (x.dueOn || "9").localeCompare(y.dueOn || "9"));
  return (
    <div>
      <ActionButton kind="sign" small type="button" onClick={() => setOpen(true)}>
        {current !== schoolFee ? "Change agreed fee" : "Set agreed fee"}
      </ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} wide title={`Fee plan · ${name} · ${year}`}>
        <form action={action} onSubmit={save} aria-label={`${name}'s agreed fee for ${year}`} className="grid gap-[var(--space-3)] md:grid-cols-[minmax(0,1fr)_17rem]">
          <input type="hidden" name="family" value={family} />
          <input type="hidden" name="child" value={child} />
          <input type="hidden" name="year" value={year} />
          <input type="hidden" name="from" value={from} />
          <input type="hidden" name="agreed" value={agreed} />
          <input type="hidden" name="note" value={why} />
          <input type="hidden" name="lines" value={lines} />
          <div className="grid content-start gap-[var(--space-3)]">
            <div className="flex flex-wrap items-end gap-[var(--space-3)]">
              <p className="grid">
                <span className={MUTED}>School&apos;s fee</span>
                <strong className="num">{rs(schoolFee)}</strong>
              </p>
              <label className="b-field">
                Agreed fee for {year}
                <input value={agreed} onChange={(e) => { setAgreed(e.target.value); redo(rows, okAmount(e.target.value) ? num(e.target.value) : 0); }} inputMode="decimal" className="num text-right" />
              </label>
              <p className={target && concession > 0 ? "font-semibold text-[var(--state-ok)]" : MUTED}>
                {!target ? "" : concession > 0 ? `Concession ${rs(concession)}` : concession < 0 ? `${rs(-concession)} above the school's fee` : "No concession"}
              </p>
            </div>
            <label className="b-field">
              Why (kept in the history, never shown to the parent)
              <input value={why} onChange={(e) => setWhy(e.target.value)} />
            </label>
            {/* one list: one-time fees and lines already due stay; the instalments to come are edited in place */}
            <ul aria-label="Instalments" className="grid gap-[var(--space-1)]">
              <li aria-hidden="true" className={`${ROWS} ${MUTED} font-semibold`}><span>Line</span><span>Due on</span><span className="text-right">Amount</span><span /><span /></li>
              {[...oneTime, ...due].map((l, i) => (
                <li key={`kept${i}`} className={`${ROWS} bg-[var(--surface)] py-[var(--space-1)]`}>
                  <span className="pl-[var(--space-2)]">{l.label}{i < oneTime.length ? <span className={MUTED}> · one-time</span> : null}</span>
                  <span className="num whitespace-nowrap">{dmy(l.dueOn)}</span>
                  <span className="num text-right">{rs(l.amount)}</span>
                  <span>{state(l.dueOn)}</span>
                  <span />
                </li>
              ))}
              {rows.map((r, i) => (
                <li key={i} className={ROWS}>
                  <span className="b-field min-w-0"><input className="w-full min-w-0" aria-label={`Instalment ${due.length + i + 1} name`} value={r.label} onChange={(e) => set(i, "label", e.target.value)} /></span>
                  <span className="b-field min-w-0"><input className="w-full min-w-0" aria-label={`Instalment ${due.length + i + 1} due on`} type="date" min={today} value={r.dueOn} onChange={(e) => set(i, "dueOn", e.target.value)} /></span>
                  <span className="b-field min-w-0"><input className="num w-full min-w-0 text-right" aria-label={`Instalment ${due.length + i + 1} amount`} inputMode="decimal" value={r.amount} onChange={(e) => type(i, e.target.value)} /></span>
                  <span className="flex flex-wrap items-center gap-[var(--space-1)]">{tag(r)}{r.dueOn ? state(r.dueOn) : null}</span>
                  <Button type="button" variant="outline" size="sm" aria-label={`Remove instalment ${due.length + i + 1}`} onClick={() => redo(rows.filter((_, j) => j !== i))}>✕</Button>
                </li>
              ))}
              <li className={`${ROWS} border-t border-[var(--line)] pt-[var(--space-1)]`}>
                <strong>Agreed fee{once ? <span className={MUTED}> (one-time {rs(once)} on top)</span> : null}</strong><span />
                <strong className="num text-right">{rs(total)}</strong>
                <span role="status" className={gap === 0 && target ? "font-semibold text-[var(--state-ok)]" : "font-semibold text-[var(--state-late)]"}>
                  {!target ? "Type the fee." : gap === 0 ? "✓ adds up" : gap > 0 ? `${rs(gap)} to place` : `${rs(-gap)} over`}
                </span>
                <span />
              </li>
            </ul>
            <div className="flex flex-wrap items-center gap-[var(--space-2)]">
              <ActionButton kind="make" small type="button" onClick={() => redo([...rows, { label: nth(due.length + rows.length + 1), dueOn: "", amount: "", pinned: false }])}>Add instalment</ActionButton>
              <Button type="button" variant="outline" size="sm" onClick={reset}>Back to the school&apos;s plan</Button>
              <span className={MUTED}>Type an amount and it is <strong>you set</strong>; the lines marked <strong>spread</strong> share what is left.</span>
            </div>
            {said ? <p role="alert" className="text-[length:var(--text-label)] text-[var(--state-late)]">{said}</p> : null}
            <div className="flex flex-wrap gap-[var(--space-2)] border-t border-[var(--line)] pt-[var(--space-2)]">
              <Button type="submit">Save fee plan</Button>
              <Button type="button" variant="outline" onClick={() => { setOpen(false); setSaid(""); }}>Cancel</Button>
            </div>
          </div>
          {/* what the parent will see (ADR 0228 item 4): the school's fee, the concession, the agreed fee and the dates; never the reason */}
          <Card as="section" compact aria-label="What the parent sees" className="grid content-start gap-[var(--space-1)] bg-[var(--surface)]">
            <p className={`${MUTED} font-semibold`}>What the parent sees</p>
            <p>School&apos;s fee <span className="num">{rs(schoolFee)}</span>{target && concession > 0 ? <> · concession <span className="num">{rs(concession)}</span></> : null}</p>
            <p>Agreed fee <strong className="num">{rs(target)}</strong></p>
            <ul className="grid gap-[var(--space-1)]">
              {seen.map((l, i) => (
                <li key={i} className="flex justify-between gap-[var(--space-2)]">
                  <span>{l.label}<span className={`${MUTED} block`}>{l.dueOn ? dmy(l.dueOn) : "no date yet"}</span></span>
                  <span className="num">{rs(l.amount)}</span>
                </li>
              ))}
            </ul>
            <p className={MUTED}>Nothing is sent when you save. Reminders and the pay link follow these dates.</p>
          </Card>
        </form>
      </Dialog>
    </div>
  );
}
