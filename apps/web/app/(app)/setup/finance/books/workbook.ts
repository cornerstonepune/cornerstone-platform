import { workbook, type Cell } from "@/lib/xlsx";
import { ROUTE } from "../../../fees/data";
import { BUSINESSES } from "../words";
import type { Register, State } from "./data";

const STATE: Record<State, string> = { stands: "", reversed: "Reversed later", reversal: "Reverses an earlier line" };

// The fee register as an Excel file (ADR 0303): every fee, every payment, and where each family stands, one sheet each.
export function registerWorkbook(r: Register): Buffer {
  const fees: Cell[][] = r.charges.map((c) => [{ day: c.day }, c.family, c.child, c.words, c.year, c.business ? BUSINESSES[c.business].name : null, c.entity ?? "Not chosen", c.amount, c.left, STATE[c.state]]);
  // money brought forward was loaded with a stand-in day, so it is given no day here
  const money: Cell[][] = r.payments.map((p) => [p.route === "brought_forward" ? null : { day: p.day }, p.receipt, p.family, ROUTE[p.route] ?? p.route, p.reference, p.for, p.amount, STATE[p.state]]);
  const families: Cell[][] = r.families.map((f) => [f.family, f.due, f.received, f.unpaid, f.ahead, f.next_year, f.spare]);
  return workbook([
    { name: "Fees charged", rows: [["Falls due", "Family", "Child", "Fee", "School year", "Business", "Legal entity", "Amount", "Still to pay", "Note"], ...fees] },
    { name: "Money received", rows: [["Received", "Receipt", "Family", "How", "Reference", "For", "Amount", "Note"], ...money] },
    { name: "Where families stand", rows: [["Family", "Fell due", "Received", "Due and unpaid", "Paid in advance", "Received for a year not begun", "Received for no fee yet"], ...families] },
  ]);
}
