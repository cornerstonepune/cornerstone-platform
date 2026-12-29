"use client";

// The founders' windows on a bank line (ADR 0310): what a payment out was, what money in that is no fee was, and undoing either.
import { useState } from "react";
import { EditWindow, FIELD, LABEL } from "@/components/edit-window";
import { Button } from "@/components/ui/button";
import { rs } from "@/lib/money-format";
import { useWindow } from "../../setup/finance/use-window";
import { BUSINESSES, DAY, EARNERS, MONTH, monthsFrom, shiftMonth, type Business } from "../../setup/finance/words";
import { nameLine, settle, spend, undo, type SpendFields } from "./explain-actions";
import type { Done, Kind, Line, OpenBill, OpenPay } from "./founder";

type Option = { id: string; name: string };
const paise = (n: number) => Math.round(n * 100);

function Pick({ label, value, set, options, none }: { label: string; value: string; set: (v: string) => void; options: Option[]; none?: string }) {
  return (
    <label className={LABEL}>
      {label}
      <select value={value} onChange={(e) => set(e.target.value)} className={FIELD}>
        {none ? <option value="">{none}</option> : null}
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </label>
  );
}
/** Ticks of what one payment paid. */
function Ticks({ label, rows, on, flip }: { label: string; rows: Option[]; on: string[]; flip: (id: string) => void }) {
  return (
    <fieldset className="m-0 grid gap-0 border-0 p-0">
      <legend className={LABEL}>{label}</legend>
      {rows.map((r) => (
        <label key={r.id} className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)]">
          <input type="checkbox" checked={on.includes(r.id)} onChange={() => flip(r.id)} />
          {r.name}
        </label>
      ))}
    </fieldset>
  );
}
const Says = ({ line }: { line: Line }) => <p className="m-0 break-words">{DAY(line.line_on)}, {rs(line.amount)}: {line.narration || "the bank says nothing"}</p>;

/** What a payment out was: a bill or salaries already entered, an expense nobody entered, or neither (a transfer, a tax, a loan). */
export function Explain({ line, bills, pay, kinds, heads, campuses }: { line: Line; bills: OpenBill[]; pay: OpenPay[]; kinds: Kind[]; heads: string[]; campuses: Option[] }) {
  const same = bills.filter((b) => paise(b.amount) === paise(line.amount));
  const runs = Object.values(Object.groupBy(pay, (p) => `${p.month} ${p.entity}`)).map((r) => r!);
  const run = runs.find((r) => r.reduce((t, p) => t + paise(p.amount), 0) === paise(line.amount)) ?? pay.filter((p) => paise(p.amount) === paise(line.amount)).slice(0, 1);
  const firstBills = same.length === 1 && !run.length ? [same[0].id] : [];
  const g = line.guess;
  const firstSpend: SpendFields = { vendor: g?.vendor ?? "", kind: g?.kind ?? "", month: line.line_on.slice(0, 7), business: g?.business ?? "school", campus: g?.campus ?? "", gst: "", note: "" };
  const start = same.length ? "bills" : run.length ? "pay" : "spend";
  const [way, setWay] = useState<string>(start);
  const [onBills, setBills] = useState<string[]>(firstBills);
  const [onPay, setPay] = useState<string[]>(run.map((p) => p.id));
  const [f, setF] = useState(firstSpend);
  const [kind, setKind] = useState("");
  const [note, setNote] = useState("");
  const set = (k: keyof SpendFields) => (v: string) => setF((was) => ({ ...was, [k]: v }));
  const flip = (put: typeof setBills) => (id: string) => put((was) => (was.includes(id) ? was.filter((x) => x !== id) : [...was, id]));

  const sum = way === "bills" ? bills.filter((b) => onBills.includes(b.id)).reduce((t, b) => t + paise(b.amount), 0) : pay.filter((p) => onPay.includes(p.id)).reduce((t, p) => t + paise(p.amount), 0);
  const one = way === "bills" && onBills.length === 1 ? bills.find((b) => b.id === onBills[0]) : undefined;
  // tax kept back is at most a fifth of a bill; a payment further short of it is another bill's
  const kept = one?.tds && !one.paid_on && sum > paise(line.amount) && sum - paise(line.amount) <= sum / 5 ? (sum - paise(line.amount)) / 100 : 0;
  const left = (paise(line.amount) - sum) / 100 + kept;
  const w = useWindow(() => (way === "bills" ? settle(line.id, onBills, [], kept ? String(kept) : "") : way === "pay" ? settle(line.id, [], onPay, "") : way === "spend" ? spend(line.id, f) : nameLine("out", line.id, kind, "", note)));
  const what = kinds.filter((k) => k.way === "out");
  const changes =
    way === "bills" && sum && !left
      ? [`${rs(line.amount)} paid ${bills.filter((b) => onBills.includes(b.id)).map((b) => b.vendor).join(", ")}`, "A bill still open is marked paid on the bank's day", ...(kept ? [`${rs(kept)} was kept back as TDS, owed to the government`] : [])]
      : way === "pay" && sum && !left
        ? [`${rs(line.amount)} paid ${onPay.length} ${onPay.length === 1 ? "salary" : "salaries"}`]
        : way === "spend" && f.vendor.trim() && f.kind
          ? [`${f.vendor.trim()}: ${rs(line.amount)} for ${f.kind}, a cost of ${MONTH(f.month)}`, `Borne by ${BUSINESSES[f.business as Business].name}`]
          : way === "kind" && kind
            ? [`${rs(line.amount)}: ${what.find((k) => k.code === kind)?.name}`, "Not a cost: the profit and loss does not change"]
            : [];
  const tally = sum ? <p className="m-0" role="status">{left ? `${rs(Math.abs(left))} ${left > 0 ? "still to find" : "too much"}` : "Adds up to the payment"}</p> : null;
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-explain={line.id}>
        Say what it was<span className="sr-only">: {rs(line.amount)} on {DAY(line.line_on)}</span>
      </Button>
      <EditWindow {...w.window} keeps="This is kept on the bank line with your name." title={`${rs(line.amount)} paid out`} changes={changes} confirmLabel="Yes, save it">
        <Says line={line} />
        <Pick
          label="What was it?"
          value={way}
          set={setWay}
          options={[{ id: "spend", name: "An expense not entered yet" }, ...(bills.length ? [{ id: "bills", name: "A bill already entered" }] : []), ...(pay.length ? [{ id: "pay", name: "Salaries" }] : []), { id: "kind", name: "Not an expense: a transfer, a tax, a loan" }]}
        />
        {way === "bills" ? <><Ticks label="The bills it paid" on={onBills} flip={flip(setBills)} rows={[...same, ...bills.filter((b) => !same.includes(b))].map((b) => ({ id: b.id, name: [b.vendor, b.bill_no, rs(b.amount), b.paid_on ? `marked paid ${DAY(b.paid_on)}` : `due ${DAY(b.due_on)}`].filter(Boolean).join(" · ") }))} />{kept ? <p className="m-0" role="status">{rs(kept)} less than the bill: kept back as TDS</p> : tally}</> : null}
        {way === "pay" ? <><Ticks label="The salaries it paid" on={onPay} flip={flip(setPay)} rows={pay.map((p) => ({ id: p.id, name: `${p.who ?? "Staff"} · ${MONTH(p.month)} · ${rs(p.amount)}` }))} />{tally}</> : null}
        {way === "spend" ? (
          <>
            <label className={LABEL}>Paid to<input value={f.vendor} onChange={(e) => set("vendor")(e.target.value)} className={FIELD} maxLength={120} autoComplete="off" /></label>
            <Pick label="What it was for" value={f.kind} set={set("kind")} options={heads.map((h) => ({ id: h, name: h }))} none="Choose one" />
            <Pick label="Business" value={f.business} set={set("business")} options={Object.entries(BUSINESSES).map(([id, b]) => ({ id, name: b.name }))} />
            <Pick label="Campus" value={f.campus} set={set("campus")} options={campuses} none="Not one campus" />
            <Pick label="The month it is a cost of" value={f.month} set={set("month")} options={monthsFrom(shiftMonth(line.line_on.slice(0, 7), -12), 25).map((m) => ({ id: m, name: MONTH(m) }))} />
            <label className={LABEL}>GST inside it (₹), if any<input type="number" min="0" step="0.01" inputMode="decimal" value={f.gst} onChange={(e) => set("gst")(e.target.value)} className={FIELD} /></label>
          </>
        ) : null}
        {way === "kind" ? <Pick label="Which?" value={kind} set={setKind} options={what.map((k) => ({ id: k.code, name: k.name }))} none="Choose one" /> : null}
        {way === "spend" || way === "kind" ? <label className={LABEL}>Note, if any<input value={way === "spend" ? f.note : note} onChange={(e) => (way === "spend" ? set("note") : setNote)(e.target.value)} className={FIELD} maxLength={300} autoComplete="off" /></label> : null}
      </EditWindow>
    </>
  );
}

/** What money in was, when it is no family's fee. */
export function NameIt({ line, kinds }: { line: Line; kinds: Kind[] }) {
  const [kind, setKind] = useState("");
  const [business, setBusiness] = useState("school");
  const [note, setNote] = useState("");
  const what = kinds.filter((k) => k.way === "in");
  const is = what.find((k) => k.code === kind);
  const w = useWindow(() => nameLine("in", line.id, kind, is?.income ? business : "", note));
  const changes = is ? [`${rs(line.amount)}: ${is.name}`, is.income ? `Income of ${BUSINESSES[business as Business].name}, in the profit and loss` : "Not income: the profit and loss does not change", "It leaves the list of payments to find"] : [];
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-name={line.id}>
        Not a fee<span className="sr-only">: {rs(line.amount)} on {DAY(line.line_on)}</span>
      </Button>
      <EditWindow {...w.window} keeps="This is kept on the bank line with your name." title={`${rs(line.amount)} received`} changes={changes} confirmLabel="Yes, save it">
        <Says line={line} />
        <p className="m-0">A family&apos;s fee is recorded on the family&apos;s page, not here.</p>
        <Pick label="What was it?" value={kind} set={setKind} options={what.map((k) => ({ id: k.code, name: k.name }))} none="Choose one" />
        {is?.income ? <Pick label="Which business earned it" value={business} set={setBusiness} options={EARNERS.map((b) => ({ id: b, name: BUSINESSES[b].name }))} /> : null}
        <label className={LABEL}>Note, if any<input value={note} onChange={(e) => setNote(e.target.value)} className={FIELD} maxLength={300} autoComplete="off" /></label>
      </EditWindow>
    </>
  );
}

/** Said wrongly: the line is open again. */
export function Undo({ done }: { done: Done }) {
  const w = useWindow((why) => undo(done.way, done.id, why));
  return (
    <>
      <Button type="button" variant="ghost" onClick={w.show} data-undo={done.id}>Undo<span className="sr-only">: {rs(done.amount)}, {done.was}</span></Button>
      <EditWindow {...w.window} title={`Undo · ${rs(done.amount)}`} changes={["The bank line waits to be explained again", "An expense added from it is cancelled, and a bill it marked paid is open again"]} confirmLabel="Yes, undo it" whyNeeded="Why it is undone">
        <p className="m-0">{DAY(done.line_on)}: {done.was}</p>
      </EditWindow>
    </>
  );
}
