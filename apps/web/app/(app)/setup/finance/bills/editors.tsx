"use client";

// The windows of Bills and rent (SO-finance-bills, ADR 0285): add a bill (new, or next month's of one like rent), mark it paid, cancel it.
import { useState } from "react";
import { EditWindow, FIELD, LABEL } from "@/components/edit-window";
import { Button } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import { rs } from "@/lib/money-format";
import type { BusinessRow, Entity } from "../data";
import { useWindow } from "../use-window";
import { BUSINESSES, MONTH, monthsFrom, shiftMonth, type Business } from "../words";
import { addBill, cancelBill, payBill, saveVendor, type BillFields } from "./actions";
import type { Bill, Vendor } from "./data";

type Campus = { id: string; name: string };
/** The same day of the next month, or that month's last day. */
const nextDay = (d: string) => {
  const m = shiftMonth(d.slice(0, 7), 1);
  const last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
  return `${m}-${String(Math.min(Number(d.slice(8, 10)), last)).padStart(2, "0")}`;
};

/** A new bill; `like`: next month's bill of the same vendor, filled in from this one (rent, a subscription). */
export function AddBill({ like, month, today, kinds, campuses, entities, businesses, vendors = [] }: { like?: Bill; vendors?: Vendor[]; month: string; today: string; kinds: string[]; campuses: Campus[]; entities: Entity[]; businesses: BusinessRow[] }) {
  const entityOf = (b: string) => businesses.find((x) => x.code === b)?.entity_id ?? "";
  const first: BillFields = like
    ? { vendor: like.vendor, kind: like.kind, bill_no: "", billed_on: nextDay(like.billed_on), due_on: nextDay(like.due_on), for_month: shiftMonth(like.for_month, 1), amount: String(like.amount), gst: like.gst_amount ? String(like.gst_amount) : "", business: like.business, campus: like.campus_id ?? "", entity: like.entity_id, note: like.note ?? "" }
    : { vendor: "", kind: "", bill_no: "", billed_on: today, due_on: today, for_month: month, amount: "", gst: "", business: "school", campus: "", entity: entityOf("school"), note: "" };
  const [b, setB] = useState(first);
  const set = (k: keyof BillFields) => (v: string) => setB((was) => ({ ...was, [k]: v, ...(k === "business" ? { entity: entityOf(v) || was.entity } : {}) }));
  // a vendor on the list fills in what its bills are usually for; what the founder chose stays, what an earlier match filled in does not
  const [filled, setFilled] = useState("");
  const setVendor = (v: string) => {
    const known = vendors.find((x) => x.name.toLowerCase() === v.trim().toLowerCase());
    const free = !b.kind || b.kind === filled;
    if (free) setFilled(known?.kind ?? "");
    setB((was) => ({ ...was, vendor: v, ...(free && filled && !known ? { kind: "", business: first.business, entity: first.entity } : {}), ...(free && known ? { kind: known.kind ?? "", ...(known.business ? { business: known.business, entity: entityOf(known.business) || was.entity } : {}) } : {}) }));
  };
  const w = useWindow(() => addBill(b), () => setB(first));
  const ready = b.vendor.trim() && b.kind && Number(b.amount) > 0 && b.entity && b.billed_on && b.due_on;
  const changes = ready
    ? [`${b.vendor.trim()}: ${rs(b.amount)} for ${b.kind}, ${MONTH(b.for_month)}`, `Borne by ${BUSINESSES[b.business as Business].name}, ${entities.find((e) => e.id === b.entity)?.name}`, "A saved bill is not changed: a mistake is cancelled and entered again"]
    : [];
  const text = (label: string, k: keyof BillFields, type = "text", more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={LABEL}>
      {label}
      <input type={type} value={b[k]} onChange={(e) => set(k)(e.target.value)} className={FIELD} autoComplete="off" {...more} />
    </label>
  );
  const choice = (label: string, k: keyof BillFields, options: { id: string; name: string }[], none?: string) => (
    <label className={LABEL}>
      {label}
      <select value={b[k]} onChange={(e) => set(k)(e.target.value)} className={FIELD}>
        {none ? <option value="">{none}</option> : null}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
  const money = { min: "0", step: "0.01", inputMode: "decimal" } as const;
  return (
    <>
      <Button type="button" variant={like ? "outline" : undefined} onClick={() => (setB(first), w.show())} {...(like ? { "data-next": like.id } : { "data-add": "bill" })}>
        {like ? "Repeat next month" : "Add a bill"}
        {like ? <span className="sr-only">: {like.vendor}</span> : null}
      </Button>
      <EditWindow {...w.window} keeps="This is kept on the bill with your name." title={like ? `${like.vendor}, ${MONTH(shiftMonth(like.for_month, 1))}` : "Add a bill"} changes={changes} confirmLabel="Yes, add it">
        <p className="m-0">Not what a member of staff paid and claimed: that is counted already.</p>
        {text("Vendor or landlord", "vendor", "text", { maxLength: 120, onChange: (e) => setVendor(e.target.value), ...(vendors.length ? { list: "vendors" } : {}) })}
        {vendors.length ? <datalist id="vendors">{vendors.map((v) => <option key={v.id} value={v.name} />)}</datalist> : null}
        {choice("What it is for", "kind", kinds.map((k) => ({ id: k, name: k })), "Choose one")}
        {text("Total on the bill (₹)", "amount", "number", money)}
        {text("GST inside that total (₹), if any", "gst", "number", money)}
        {text("Bill number, if any", "bill_no", "text", { maxLength: 60 })}
        {text("Bill date", "billed_on", "date")}
        {text("Pay by", "due_on", "date")}
        {choice("The month it is a cost of", "for_month", monthsFrom(shiftMonth(b.for_month, -12), 25).map((m) => ({ id: m, name: MONTH(m) })))}
        {choice("Business", "business", Object.entries(BUSINESSES).map(([id, x]) => ({ id, name: x.name })))}
        {choice("Campus", "campus", campuses, "Not one campus")}
        {choice("Legal entity on the bill", "entity", entities, "Choose one")}
        {text("Note, if any", "note", "text", { maxLength: 300 })}
      </EditWindow>
    </>
  );
}

/** Mark a bill paid: the day, the bank reference and, while the entity's TDS is on, the tax kept back. */
export function PayBill({ bill, today, tds }: { bill: Bill; today: string; tds: boolean }) {
  const [on, setOn] = useState(today);
  const [ref, setRef] = useState("");
  const [kept, setKept] = useState("");
  const w = useWindow(() => payBill(bill.id, on, ref, tds ? kept : ""));
  const back = tds ? Number(kept) || 0 : 0;
  const changes = on && ref.trim() ? [`${rs(bill.amount - back)} paid to ${bill.vendor}`, ...(back ? [`${rs(back)} kept back as TDS, owed to the government`] : []), "A payment marked here is not undone"] : [];
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-pay={bill.id}>
        <Icon name="money" size={16} />
        Mark paid
        <span className="sr-only">: {bill.vendor}</span>
      </Button>
      <EditWindow {...w.window} keeps="This is kept on the bill with your name." title={`${bill.vendor}, ${rs(bill.amount)}`} changes={changes} confirmLabel="Yes, it is paid">
        <label className={LABEL}>
          Paid on
          <input type="date" value={on} max={today} onChange={(e) => setOn(e.target.value)} className={FIELD} />
        </label>
        <label className={LABEL}>
          Bank reference, or cash
          <input value={ref} onChange={(e) => setRef(e.target.value)} className={FIELD} maxLength={60} autoComplete="off" />
        </label>
        {tds ? (
          <label className={LABEL}>
            TDS kept back (₹), if any
            <input type="number" min="0" step="0.01" value={kept} onChange={(e) => setKept(e.target.value)} className={FIELD} />
          </label>
        ) : null}
      </EditWindow>
    </>
  );
}

/** Cancel a bill entered wrongly, with the why the database asks for. */
export function CancelBill({ bill }: { bill: Bill }) {
  const w = useWindow((why) => cancelBill(bill.id, why));
  return (
    <>
      <Button type="button" variant="ghost" onClick={w.show} data-cancel={bill.id}>
        Cancel bill
        <span className="sr-only">: {bill.vendor}</span>
      </Button>
      <EditWindow {...w.window} keeps="This is kept on the bill with your name." title={`Cancel · ${bill.vendor}`} changes={[`${rs(bill.amount)} from ${bill.vendor} no longer counts as a cost`]} confirmLabel="Yes, cancel it" whyNeeded="Why it is cancelled">
        <p className="m-0">
          {bill.kind}, {MONTH(bill.for_month)}, {rs(bill.amount)}. It stays in the list, marked cancelled.
        </p>
      </EditWindow>
    </>
  );
}

/** A vendor's tax numbers and usual head (ADR 0313). The database checks each number. */
export function EditVendor({ vendor, kinds }: { vendor: Vendor; kinds: string[] }) {
  const [pan, setPan] = useState(vendor.pan ?? "");
  const [gstin, setGstin] = useState(vendor.gstin ?? "");
  const [kind, setKind] = useState(vendor.usual_kind ?? "");
  const w = useWindow(() => saveVendor(vendor.id, pan, gstin, kind));
  const tidy = (v: string) => v.replace(/\s/g, "").toUpperCase();
  const said = (what: string, now: string, was: string | null) => (now === (was ?? "") ? [] : [now ? `${what}: ${now}` : `${what} taken off`]);
  const changes = [...said("PAN", tidy(pan) || tidy(gstin).slice(2, 12), vendor.pan), ...said("GSTIN", tidy(gstin), vendor.gstin), ...said("Usually for", kind, vendor.usual_kind)];
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-vendor={vendor.id}>
        Edit<span className="sr-only">: {vendor.name}</span>
      </Button>
      <EditWindow {...w.window} keeps="This is kept on the vendor with your name." title={`V${vendor.no} · ${vendor.name}`} changes={changes} confirmLabel="Yes, save it">
        <label className={LABEL}>GSTIN, if registered<input value={gstin} onChange={(e) => setGstin(e.target.value)} className={FIELD} maxLength={20} autoComplete="off" /></label>
        <label className={LABEL}>PAN (it is inside the GSTIN)<input value={pan} onChange={(e) => setPan(e.target.value)} className={FIELD} maxLength={14} autoComplete="off" /></label>
        <label className={LABEL}>
          Usually for
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={FIELD}>
            <option value="">What its last bill was for</option>
            {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
      </EditWindow>
    </>
  );
}
