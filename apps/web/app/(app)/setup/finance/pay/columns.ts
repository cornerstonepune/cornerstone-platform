import { flat, type Col } from "../sheet";
import type { Work } from "../words";

// A salary sheet's columns (ADR 0309). Pure: no I/O.
export const PAY_COLS: Col[] = [
  { key: "name", label: "Name", needed: true, names: ["name", "staff", "staff name", "employee", "employee name", "name of employee"], help: "As on the staff list; you are asked about any other" },
  { key: "monthly", label: "Salary a month", needed: true, kind: "money", names: ["salary a month", "salary", "monthly salary", "gross", "gross salary", "monthly", "amount", "ctc a month"], help: "Before anything is kept back" },
  { key: "from", label: "From the month", kind: "month", names: ["from the month", "from", "from month", "since", "month", "effective from", "with effect from"], help: "The month chosen above when empty" },
  { key: "work", label: "Work", names: ["work", "their work", "kind of work", "level"], help: "Teaching, Campus or Office" },
  { key: "business", label: "Business", names: ["business", "vertical", "unit", "division"], help: "School, Daycare, Clubs, Transport or Shared" },
  { key: "campus", label: "Campus", names: ["campus", "location", "branch"], help: "If they work at one campus" },
  { key: "entity", label: "Company", names: ["company", "legal entity", "entity", "employed by", "employer"], help: "The company that employs them" },
  { key: "why", label: "Why", names: ["why", "reason", "letter", "note", "notes", "remarks"], help: "The letter or the review it follows" },
];
export const WORK_CELL: Record<Work, string> = { teaching: "Teaching", campus: "Campus", central: "Office" };
/** "Teacher", "Campus staff", "Office" → the kind of work; or null. */
export function workOf(word: string): Work | null {
  const w = flat(word);
  return /^teach|^educator/.test(w) ? "teaching" : /campus/.test(w) ? "campus" : /^office|^central|^admin/.test(w) ? "central" : null;
}
