"use client";

// The windows of Salaries and pay (SO-finance-pay, ADR 0286): a salary from a month, opening a month, one payslip, and closing an entity's month.
import { useState } from "react";
import { EditWindow, FIELD, LABEL } from "@/components/edit-window";
import { Button } from "@/components/ui/button";
import { rs } from "@/lib/money-format";
import type { BusinessRow, Entity } from "../data";
import { useWindow } from "../use-window";
import { BUSINESSES, ITEMS, MONTH, WORK, monthsFrom, shiftMonth, type Business, type Work } from "../words";
import { closePay, dropPay, setSalary, setSlip, startPay } from "./actions";
import type { Kept, Person, Slip } from "./data";

/** What a person is paid from a month: a first salary, a raise, a move, or 0 when they stop. */
export function SalaryEditor({ person, month, campuses, entities, businesses }: { person: Person; month: string; campuses: { id: string; name: string }[]; entities: Entity[]; businesses: BusinessRow[] }) {
  const entityOf = (b: string) => businesses.find((x) => x.code === b)?.entity_id ?? "";
  const first = { from: month, monthly: person.monthly === null ? "" : String(person.monthly), business: person.business ?? "school", work: person.level ?? "", campus: person.campus_id ?? "", entity: person.entity_id ?? entityOf("school") };
  const [s, setS] = useState(first);
  const set = (k: keyof typeof first) => (e: { target: { value: string } }) => setS((was) => ({ ...was, [k]: e.target.value, ...(k === "business" ? { entity: entityOf(e.target.value) || was.entity } : {}) }));
  const w = useWindow((why) => setSalary(person.staff_id, s.from, s.monthly, s.business, s.campus, s.entity, why, s.work));
  const n = Number(s.monthly);
  const same = person.monthly === n && s.business === person.business && s.work === (person.level ?? "") && s.campus === (person.campus_id ?? "") && s.entity === person.entity_id;
  const changes =
    s.monthly === "" || !(n >= 0) || !s.entity || (n > 0 && !s.work) || same
      ? []
      : n === 0
        ? [`${person.name} is not paid from ${MONTH(s.from)}`]
        : [`${person.name} is paid ${rs(n)} a month from ${MONTH(s.from)}${person.monthly ? ` (now ${rs(person.monthly)})` : ""}`, `By ${entities.find((e) => e.id === s.entity)?.name}, for ${BUSINESSES[s.business as Business].name}`, `Work: ${WORK[s.work as Work]}`];
  return (
    <>
      <Button type="button" variant="outline" onClick={() => (setS(first), w.show())} data-salary={person.staff_id}>
        {person.monthly === null ? "Add salary" : "Change"}
        <span className="sr-only">: {person.name}</span>
      </Button>
      <EditWindow {...w.window} keeps="This is kept in the salary table, for founders only, with your name." title={`Salary · ${person.name}`} changes={changes} confirmLabel="Yes, save it" whyNeeded="Why: the letter or the review it follows">
        <label className={LABEL}>
          Salary a month, before anything is kept back (₹). 0 when they stop
          <input type="number" min="0" step="0.01" inputMode="decimal" value={s.monthly} onChange={set("monthly")} className={FIELD} autoComplete="off" />
        </label>
        <label className={LABEL}>
          From the month
          <select value={s.from} onChange={set("from")} className={FIELD}>
            {monthsFrom(shiftMonth(month, -12), 25).map((m) => (
              <option key={m} value={m}>
                {MONTH(m)}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Business
          <select value={s.business} onChange={set("business")} className={FIELD}>
            {Object.entries(BUSINESSES).map(([id, b]) => (
              <option key={id} value={id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Their work
          <select value={s.work} onChange={set("work")} className={FIELD}>
            <option value="">Choose one</option>
            {Object.entries(WORK).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Campus
          <select value={s.campus} onChange={set("campus")} className={FIELD}>
            <option value="">Not one campus</option>
            {campuses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Employed by
          <select value={s.entity} onChange={set("entity")} className={FIELD}>
            <option value="">Choose one</option>
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
      </EditWindow>
    </>
  );
}

/** Open a month's pay: a payslip for each person with a salary. */
export function StartPay({ month, people }: { month: string; people: number }) {
  const w = useWindow(() => startPay(month));
  return (
    <>
      <Button type="button" onClick={w.show} data-start={month}>
        Open {MONTH(month)}&rsquo;s pay
      </Button>
      <EditWindow {...w.window} keeps="You can drop the drafts again until they are closed." title={`Open pay · ${MONTH(month)}`} changes={[`A draft payslip for each of ${people} ${people === 1 ? "person" : "people"} with a salary`, "Nobody is paid or told anything"]} confirmLabel="Yes, open it">
        <p className="m-0">You check each payslip, pay from the bank, then close the month here.</p>
      </EditWindow>
    </>
  );
}

/** Drop a month opened by mistake: its drafts go, its closed payslips stay. */
export function DropPay({ month, drafts }: { month: string; drafts: number }) {
  const w = useWindow(() => dropPay(month));
  return (
    <>
      <Button type="button" variant="ghost" onClick={w.show} data-drop={month}>
        Drop the drafts
      </Button>
      <EditWindow {...w.window} keeps="Salaries stay as they are." title={`Drop the drafts · ${MONTH(month)}`} changes={[`${drafts} draft ${drafts === 1 ? "payslip goes" : "payslips go"}, with what was typed on ${drafts === 1 ? "it" : "them"}`]} confirmLabel="Yes, drop them">
        <p className="m-0">For a month opened by mistake. Nothing that is paid changes.</p>
      </EditWindow>
    </>
  );
}

const BOTH: Partial<Record<Kept, string>> = { pf: "employer_pf", esi: "employer_esi", lwf: "employer_lwf" };

/** One open payslip: days not paid, an extra, and what is kept back for each switch that is on. */
export function SlipEditor({ slip, on }: { slip: Slip; on: Kept[] }) {
  const said = (n: number) => (n ? String(n) : "");
  const fields = on.flatMap((k) => [{ k: k as string, label: `${ITEMS[k].name}, kept from pay (₹)` }, ...(BOTH[k] ? [{ k: BOTH[k], label: `${ITEMS[k].name}, the school's share (₹)` }] : [])]);
  const now = (k: string) => said(slip[k as keyof Slip] as number);
  const first = { unpaid: said(slip.unpaid_days), extra: said(slip.extra), why: slip.extra_why ?? "", back: Object.fromEntries(fields.map((f) => [f.k, now(f.k)])) as Record<string, string> };
  const [s, setS] = useState(first);
  const w = useWindow(() => setSlip(slip.id, s.unpaid, s.extra, s.why, s.back));
  const n = (v: string) => Number(v) || 0;
  const pay = Math.round((slip.monthly * (slip.days - n(s.unpaid)) * 100) / slip.days) / 100 + n(s.extra);
  const back = on.reduce((t, k) => t + n(s.back[k]), 0);
  const moved = s.unpaid !== first.unpaid || s.extra !== first.extra || s.why !== first.why || fields.some((f) => s.back[f.k] !== first.back[f.k]);
  const changes = !moved || (n(s.extra) !== 0 && !s.why.trim()) ? [] : [`Pay ${rs(pay)}${n(s.unpaid) ? `, ${n(s.unpaid)} of ${slip.days} days not paid` : ""}`, ...(back ? [`${rs(back)} kept back`] : []), `${rs(pay - back + slip.claims)} to the bank${slip.claims ? `, with ${rs(slip.claims)} of claims` : ""}`];
  return (
    <>
      <Button type="button" variant="outline" onClick={() => (setS(first), w.show())} data-slip={slip.id}>
        Edit
        <span className="sr-only">: {slip.name}</span>
      </Button>
      <EditWindow {...w.window} keeps="You can change it again until the month is closed." title={`${slip.name}, ${rs(slip.monthly)} a month`} changes={changes} confirmLabel="Yes, save it">
        <label className={LABEL}>
          Days not paid, out of {slip.days}
          <input type="number" min="0" max={slip.days} step="0.5" value={s.unpaid} onChange={(e) => setS({ ...s, unpaid: e.target.value })} className={FIELD} />
        </label>
        <label className={LABEL}>
          Extra this month (₹); below zero takes back a mistake
          <input type="number" step="0.01" value={s.extra} onChange={(e) => setS({ ...s, extra: e.target.value })} className={FIELD} />
        </label>
        <label className={LABEL}>
          What the extra is for (printed on the payslip)
          <input value={s.why} onChange={(e) => setS({ ...s, why: e.target.value })} className={FIELD} maxLength={200} />
        </label>
        {fields.map((f) => (
          <label key={f.k} className={LABEL}>
            {f.label}
            <input type="number" min="0" step="0.01" value={s.back[f.k]} onChange={(e) => setS({ ...s, back: { ...s.back, [f.k]: e.target.value } })} className={FIELD} />
          </label>
        ))}
      </EditWindow>
    </>
  );
}

/** Close an entity's month once the bank has paid it. Not undone: a mistake is put right next month. */
export function ClosePay({ month, entity, slips, on, today }: { month: string; entity: Entity; slips: Slip[]; on: Kept[]; today: string }) {
  const [day, setDay] = useState(today);
  const [ref, setRef] = useState("");
  const total = Math.round(slips.reduce((t, s) => t + s.net, 0) * 100) / 100;
  const claims = slips.reduce((t, s) => t + s.claims, 0);
  const w = useWindow(() => closePay(month, entity.id, day, ref, total));
  const none = on.filter((k) => !slips.some((s) => s[k] > 0));
  const changes = !day || !ref.trim() ? [] : [`${slips.length} ${slips.length === 1 ? "payslip is" : "payslips are"} closed: ${rs(total)} paid`, ...(claims ? [`${rs(claims)} of staff claims in it are marked paid`] : []), ...none.map((k) => `${ITEMS[k].name} is on, but nothing is kept back for it`), "This is not undone: a mistake is put right next month"];
  return (
    <>
      <Button type="button" onClick={w.show} data-close={entity.name}>
        Close as paid
        <span className="sr-only">: {entity.name}</span>
      </Button>
      <EditWindow {...w.window} keeps="This is kept on each payslip with your name." title={`${MONTH(month)} · ${entity.name}`} changes={changes} confirmLabel="Yes, it is paid">
        <p className="m-0">Pay the staff from the bank first. This moves no money.</p>
        <label className={LABEL}>
          Paid on
          <input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} className={FIELD} />
        </label>
        <label className={LABEL}>
          Bank reference
          <input value={ref} onChange={(e) => setRef(e.target.value)} className={FIELD} maxLength={60} autoComplete="off" />
        </label>
      </EditWindow>
    </>
  );
}
