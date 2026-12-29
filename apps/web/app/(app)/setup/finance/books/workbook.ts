import { workbook, type Cell } from "@/lib/xlsx";
import { familyNo, studentNo } from "@/lib/numbers";
import { ROUTE } from "../../../fees/data";
import { BUSINESSES } from "../words";
import type { Register, State } from "./data";

const STATE: Record<State, string> = { stands: "", reversed: "Reversed later", reversal: "Reverses an earlier line" };

// The fee register as an Excel file (ADR 0303): every fee, every payment, and where each family stands, one sheet each.
export function registerWorkbook(r: Register): Buffer {
  const fees: Cell[][] = r.charges.map((c) => [{ day: c.day }, familyNo(c.family_no), c.family, c.child_no ? studentNo(c.child_no) : null, c.child, c.words, c.year, c.business ? BUSINESSES[c.business].name : null, c.entity ?? "Not chosen", c.amount, c.left, STATE[c.state]]);
  // money brought forward was loaded with a stand-in day, so it is given no day here
  const money: Cell[][] = r.payments.map((p) => [p.route === "brought_forward" ? null : { day: p.day }, p.receipt, familyNo(p.family_no), p.family, ROUTE[p.route] ?? p.route, p.reference, p.for, p.amount, STATE[p.state]]);
  const families: Cell[][] = r.families.map((s) => [familyNo(s.family_no), s.family, s.due, s.received, s.unpaid, s.ahead, s.next_year, s.spare]);
  return workbook([
    { name: "Fees charged", rows: [["Falls due", "Family no.", "Family", "Student no.", "Child", "Fee", "School year", "Business", "Legal entity", "Amount", "Still to pay", "Note"], ...fees] },
    { name: "Money received", rows: [["Received", "Receipt", "Family no.", "Family", "How", "Reference", "For", "Amount", "Note"], ...money] },
    { name: "Where families stand", rows: [["Family no.", "Family", "Fell due", "Received", "Due and unpaid", "Paid in advance", "Received for a year not begun", "Received for no fee yet"], ...families] },
  ]);
}
