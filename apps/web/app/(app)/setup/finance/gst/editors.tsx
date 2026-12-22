"use client";

// The windows of GST invoices (SO-finance-gst, ADR 0285): an entity's address and letters, a business's code and rate, issue what waits, undo one.
import { useState } from "react";
import { EditWindow, FIELD, LABEL } from "@/components/edit-window";
import { Button } from "@/components/ui/button";
import { rs, rupees } from "@/lib/money-format";
import { useWindow } from "../use-window";
import { BUSINESSES } from "../words";
import { issueInvoices, setGstBusiness, setGstEntity, undoInvoice } from "./actions";
import type { GstBusiness, GstEntity, Invoice, Waiting } from "./data";

export function EntityInvoice({ entity }: { entity: GstEntity }) {
  const [address, setAddress] = useState(entity.address ?? "");
  const [prefix, setPrefix] = useState(entity.prefix ?? "");
  const w = useWindow(() => setGstEntity(entity.id, address, prefix));
  const changes = address.trim() && prefix.trim() && (address !== entity.address || prefix !== entity.prefix) ? [`${entity.name}'s next invoice says: ${address.trim()}`, `Its numbers begin with ${prefix}`] : [];
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-gst-entity={entity.name}>
        Edit
        <span className="sr-only">: {entity.name}</span>
      </Button>
      <EditWindow {...w.window} keeps="An invoice already issued keeps what it says." title={entity.name} changes={changes} confirmLabel="Yes, save it">
        <label className={LABEL}>
          Address on the GST certificate
          <textarea value={address} onChange={(e) => setAddress(e.target.value)} className={FIELD} maxLength={300} rows={3} />
        </label>
        <label className={LABEL}>
          Letters its invoice numbers begin with, such as CT
          <input value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase())} className={FIELD} maxLength={4} autoComplete="off" />
        </label>
      </EditWindow>
    </>
  );
}

export function BusinessRate({ row }: { row: GstBusiness }) {
  const name = BUSINESSES[row.code].name;
  const [sac, setSac] = useState(row.sac ?? "");
  const [rate, setRate] = useState(row.rate === null ? "" : String(row.rate));
  const w = useWindow((why) => setGstBusiness(row.code, sac, rate, why));
  const n = Number(rate);
  const changes = sac.trim() && n > 0 && (sac !== row.sac || n !== row.rate) ? [`${name}: ${n}% GST, code ${sac.trim()}, from the next invoice`, `Of a fee of ${rs(1000)}, ${rupees(Math.round((100000 * n) / (100 + n)) / 100)} is tax. Parents pay the same.`] : [];
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-gst-business={row.code}>
        Edit
        <span className="sr-only">: {name}</span>
      </Button>
      <EditWindow {...w.window} title={`${name} · GST`} changes={changes} confirmLabel="Yes, save it" whyNeeded="Who gave the code and rate">
        <label className={LABEL}>
          Service code (SAC)
          <input value={sac} onChange={(e) => setSac(e.target.value)} className={FIELD} maxLength={6} inputMode="numeric" autoComplete="off" />
        </label>
        <label className={LABEL}>
          GST rate (%)
          <input type="number" min="0" max="40" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} className={FIELD} />
        </label>
      </EditWindow>
    </>
  );
}

/** Issue what is ready for one entity: how many, and the tax in them, as shown; the database refuses if either moved. */
export function IssueInvoices({ entity, month, ready }: { entity: GstEntity; month: string; ready: Waiting[] }) {
  const news = ready.filter((r) => r.kind === "invoice").length;
  const back = ready.length - news;
  const tax = Math.round(ready.reduce((t, r) => t + (r.kind === "invoice" ? 1 : -1) * (r.tax ?? 0), 0) * 100) / 100;
  const w = useWindow(() => issueInvoices(entity.id, month, ready.length, tax));
  const changes = [
    ...(news ? [`${news} tax ${news === 1 ? "invoice" : "invoices"} issued today by ${entity.name}, ${rupees(ready.reduce((t, r) => t + (r.kind === "invoice" ? r.tax ?? 0 : 0), 0))} of GST in them`] : []),
    ...(back ? [`${back} credit ${back === 1 ? "note" : "notes"} for fees since reversed`] : []),
    "Nothing is sent to parents",
    "An invoice is not changed: a mistake is undone with a credit note",
  ];
  return (
    <>
      <Button type="button" onClick={w.show} data-issue={entity.name}>
        Issue {ready.length}
        <span className="sr-only">: {entity.name}</span>
      </Button>
      <EditWindow {...w.window} keeps="This is kept on each invoice with your name." title={`Issue · ${entity.name}`} changes={changes} confirmLabel="Yes, issue them">
        <p className="m-0">Each gets the entity&apos;s next number and today&apos;s date.</p>
      </EditWindow>
    </>
  );
}

export function UndoInvoice({ invoice }: { invoice: Invoice }) {
  const w = useWindow((why) => undoInvoice(invoice.id, why));
  return (
    <>
      <Button type="button" variant="ghost" onClick={w.show} data-undo={invoice.number}>
        Undo
        <span className="sr-only">: {invoice.number}</span>
      </Button>
      <EditWindow {...w.window} keeps="The credit note keeps your name." title={`Undo ${invoice.number}`} changes={[`A credit note of ${rupees(invoice.total)} against ${invoice.number}, dated today`, "The fee waits for a new invoice while it is still taxable"]} confirmLabel="Yes, issue the credit note" whyNeeded="Why (printed on the credit note)">
        <p className="m-0">
          {invoice.what}, {invoice.child_name ?? invoice.bill_to}. What the family owes does not change.
        </p>
      </EditWindow>
    </>
  );
}
