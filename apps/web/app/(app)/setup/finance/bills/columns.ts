import { flat, type Col } from "../sheet";
import { BUSINESSES, type Business } from "../words";

// An expense sheet's columns (ADR 0309) and what its words mean. Pure: no I/O.
export const BILL_COLS: Col[] = [
  { key: "vendor", label: "Vendor", needed: true, names: ["vendor", "vendor name", "vendor or landlord", "paid to", "payee", "party", "party name", "supplier", "name of vendor", "landlord"], help: "Who the money goes to" },
  { key: "amount", label: "Amount", needed: true, kind: "money", names: ["amount", "total", "total amount", "amount rs", "amount inr", "bill amount", "amount paid", "value"], help: "The whole bill, GST included" },
  { key: "what", label: "What for", names: ["what for", "what it is for", "category", "head", "expense head", "expense type", "type", "ledger", "particulars"], help: "One of the names on the second sheet; you are asked about any other" },
  { key: "billed_on", label: "Bill date", kind: "day", names: ["bill date", "date", "invoice date", "date of bill", "expense date"], help: "Or leave it empty and give the day it was paid" },
  { key: "for_month", label: "Month", kind: "month", names: ["month", "for month", "cost of", "period", "the month it is a cost of"], help: "The month it is a cost of; the bill date's month when empty" },
  { key: "bill_no", label: "Bill number", names: ["bill number", "bill no", "invoice number", "invoice no"], help: "What stops the same bill being entered twice" },
  { key: "gst", label: "GST", kind: "money", names: ["gst", "gst amount", "tax", "gst inside the total"], help: "The GST inside the total, if any" },
  { key: "business", label: "Business", names: ["business", "vertical", "unit", "division"], help: "School, Daycare, Clubs, Transport or Shared" },
  { key: "campus", label: "Campus", names: ["campus", "location", "branch"], help: "If it is one campus's cost" },
  { key: "entity", label: "Company", names: ["company", "legal entity", "entity", "billed to"], help: "The company the bill is made out to" },
  { key: "due_on", label: "Pay by", kind: "day", names: ["pay by", "due date", "due on", "due"], help: "For a bill not paid yet" },
  { key: "paid_on", label: "Paid on", kind: "day", names: ["paid on", "payment date", "paid date", "date paid", "date of payment"], help: "Empty when it is still to pay" },
  { key: "paid_ref", label: "Bank reference", names: ["bank reference", "reference", "utr", "utr no", "payment reference", "transaction id", "cheque no", "ref", "ref no", "payment mode", "mode"], help: "The UTR or cheque number, or the word cash" },
  { key: "tds", label: "TDS", kind: "money", names: ["tds", "tds kept back", "tds deducted", "tds amount"], help: "Tax kept back when it was paid, if any" },
  { key: "note", label: "Note", names: ["note", "notes", "remarks", "description", "details", "narration", "comment", "comments"], help: "Anything worth remembering" },
];

/** The kind a word means: its own name, or the one kind that holds every word of it or that it holds whole ("Electricity" is Electricity & water); or null. */
export function kindOf(word: string, kinds: string[]): string | null {
  const w = flat(word);
  if (!w) return null;
  const same = kinds.find((k) => flat(k) === w);
  if (same) return same;
  const has = (long: string, short: string) => ` ${long} `.includes(` ${short} `);
  const near = kinds.filter((k) => has(flat(k), w) || has(w, flat(k)));
  return near.length === 1 ? near[0] : null;
}
export const businessOf = (word: string): Business | null => (Object.keys(BUSINESSES) as Business[]).find((b) => flat(BUSINESSES[b].name) === flat(word)) ?? null;
/** The one thing on the list a name means: the same, or the only one that starts with or holds it; or null. */
export function named(word: string, list: { id: string; name: string }[]): string | null {
  const w = flat(word);
  const same = list.filter((x) => flat(x.name) === w);
  const near = same.length ? same : list.filter((x) => flat(x.name).includes(w));
  return w && near.length === 1 ? near[0].id : null;
}
