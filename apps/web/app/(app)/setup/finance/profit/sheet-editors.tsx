"use client";

// The balance sheet's windows (ADR 0311): a company's opening balances, and the accountant's entries.
import { useState } from "react";
import { EditWindow, FIELD, LABEL } from "@/components/edit-window";
import { Button } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import { rs } from "@/lib/money-format";
import { useWindow } from "../use-window";
import { BUSINESSES, DAY, MONTH, monthsFrom, shiftMonth, type Business } from "../words";
import { addEntry, saveOpening, undoEntry } from "./sheet-actions";
import type { Company, Spec } from "./sheet-data";

type Named = { id: string; name: string };
const ASKED: Record<Spec["side"], string> = { own: "What it owned", owe: "What it owed", owners: "The owners' money" };
/** The day before a month starts, as words: "2027-01" → "31 Dec 2026". */
const eve = (month: string) => DAY(new Date(Date.parse(`${month}-01T00:00:00Z`) - 86_400_000).toISOString());

/** The accountant's figures for one company on the day before its books start. They must balance before they can be saved. */
export function OpeningEditor({ company, spec, now }: { company: Pick<Company, "id" | "name" | "from" | "opening">; spec: Spec[]; now: string }) {
  const months = monthsFrom(shiftMonth(now, -11), 14);
  const [start, setStart] = useState(company.from?.slice(0, 7) ?? months.find((m) => m > now && m.endsWith("-01")) ?? now);
  const was = Object.fromEntries(spec.map((s) => [s.code, company.opening?.[s.code] ? String(s.side === "own" ? company.opening[s.code] : -company.opening[s.code]) : ""]));
  const [typed, setTyped] = useState<Record<string, string>>(was);
  const num = (code: string) => Number((typed[code] ?? "").replace(/[₹,\s]/g, ""));
  const total = (...sides: Spec["side"][]) => Math.round(spec.filter((s) => sides.includes(s.side)).reduce((t, s) => t + (num(s.code) || 0), 0) * 100) / 100;
  const figures = Object.fromEntries(spec.filter((s) => num(s.code)).map((s) => [s.code, num(s.code)]));
  const w = useWindow((why) => saveOpening(company.id, start, figures, why));
  const own = total("own"), rest = total("owe", "owners"), off = Math.round((own - rest) * 100) / 100;
  const bad = spec.some((s) => !Number.isFinite(num(s.code)));
  const same = company.from?.slice(0, 7) === start && spec.every((s) => (num(s.code) || 0) === (Number(was[s.code]) || 0));
  const changes = bad || off || same ? [] : [`${company.name} owned ${rs(own)} on ${eve(start)}, and owed ${rs(total("owe"))}`, `Its books start on ${DAY(`${start}-01`)}`];
  return (
    <>
      <Button type="button" variant={company.from ? "outline" : undefined} onClick={w.show} data-opening={company.name}>
        {company.from ? "Change balances" : "Opening balances"}
        <span className="sr-only">: {company.name}</span>
      </Button>
      <EditWindow {...w.window} title={`Opening balances · ${company.name}`} changes={changes} confirmLabel="Yes, save them" keeps="These are kept with your name; earlier figures stay on record." whyNeeded={company.from ? "Why they change" : undefined}>
        <label className={LABEL}>
          The books start in
          <select value={start} onChange={(e) => setStart(e.target.value)} className={FIELD}>
            {(months.includes(start) ? months : [start, ...months]).map((m) => <option key={m} value={m}>{MONTH(m)}</option>)}
          </select>
        </label>
        <p className="m-0">Type what your accountant has for {eve(start)}. Leave a line empty if it was nothing.</p>
        {(Object.keys(ASKED) as Spec["side"][]).map((side) => (
          <fieldset key={side} className="m-0 grid gap-[var(--space-2)] border-0 p-0">
            <legend className="p-0"><strong>{ASKED[side]}</strong></legend>
            {spec.filter((s) => s.side === side).map((s) => (
              <label key={s.code} className={LABEL}>
                {s.name}
                <input name={s.code} value={typed[s.code] ?? ""} onChange={(e) => setTyped((t) => ({ ...t, [s.code]: e.target.value }))} className={FIELD} inputMode="decimal" autoComplete="off" />
              </label>
            ))}
          </fieldset>
        ))}
        <p className="m-0" role="status">
          {bad ? "One of these is not a number." : off ? `Owned ${rs(own)}; owed and the owners' ${rs(rest)}. These must be equal: ${rs(Math.abs(off))} apart.` : `It balances at ${rs(own)}.`}
        </p>
      </EditWindow>
    </>
  );
}

export function EntryAdder({ companies, kinds, month }: { companies: Named[]; kinds: { code: string; name: string }[]; month: string }) {
  const [entity, setEntity] = useState(companies.length === 1 ? companies[0].id : "");
  const [kind, setKind] = useState("");
  const [when, setWhen] = useState(month);
  const [amount, setAmount] = useState("");
  const [business, setBusiness] = useState<Business>("shared");
  const [note, setNote] = useState("");
  const n = Number(amount.replace(/[₹,\s]/g, ""));
  const w = useWindow(() => addEntry(entity, kind, when, n, business, note), () => (setKind(""), setAmount(""), setNote("")));
  const what = kinds.find((k) => k.code === kind)?.name, whose = companies.find((c) => c.id === entity)?.name;
  const changes = what && whose && n > 0 ? [`${what} of ${rs(n)} is a cost of ${whose} in ${MONTH(when)}, under ${BUSINESSES[business].name}`, "No money moves"] : [];
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-entry="new"><Icon name="act-make" size={16} />Add an entry</Button>
      <EditWindow {...w.window} title="Accountant's entry" changes={changes} confirmLabel="Yes, add it" keeps="This is kept with your name. It can be taken back.">
        <label className={LABEL}>
          Company
          <select value={entity} onChange={(e) => setEntity(e.target.value)} className={FIELD}>
            <option value="">Choose one</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className={LABEL}>
          What it is
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={FIELD}>
            <option value="">Choose one</option>
            {kinds.map((k) => <option key={k.code} value={k.code}>{k.name}</option>)}
          </select>
        </label>
        <label className={LABEL}>
          Month
          <select value={when} onChange={(e) => setWhen(e.target.value)} className={FIELD}>
            {monthsFrom(shiftMonth(month, -11), 12).map((m) => <option key={m} value={m}>{MONTH(m)}</option>)}
          </select>
        </label>
        <label className={LABEL}>
          Amount (₹)
          <input value={amount} onChange={(e) => setAmount(e.target.value)} className={FIELD} inputMode="decimal" autoComplete="off" />
        </label>
        <label className={LABEL}>
          Business
          <select value={business} onChange={(e) => setBusiness(e.target.value as Business)} className={FIELD}>
            {(Object.keys(BUSINESSES) as Business[]).map((b) => <option key={b} value={b}>{BUSINESSES[b].name}</option>)}
          </select>
        </label>
        <label className={LABEL}>
          Note (optional)
          <input value={note} onChange={(e) => setNote(e.target.value)} className={FIELD} maxLength={300} autoComplete="off" />
        </label>
      </EditWindow>
    </>
  );
}

export function EntryUndo({ entry }: { entry: { id: string; words: string } }) {
  const w = useWindow((why) => undoEntry(entry.id, why));
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-undo={entry.id}>Take back<span className="sr-only">: {entry.words}</span></Button>
      <EditWindow {...w.window} title="Take back an entry" changes={[`${entry.words} no longer counts`]} confirmLabel="Yes, take it back" whyNeeded="Why" keeps="The entry and your reason stay on record.">
        <p className="m-0">{entry.words}</p>
      </EditWindow>
    </>
  );
}
