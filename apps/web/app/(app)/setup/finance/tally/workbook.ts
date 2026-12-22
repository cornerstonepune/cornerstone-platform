import { workbook, type Cell } from "@/lib/xlsx";
import { BUSINESSES } from "../words";
import { sum, type EntityFile, type Entry } from "./data";

// One entity's month in the layout of Tally's own sample file for vouchers ("Vouchers in Default Template", help.tallysolutions.com, read 22 Dec
// 2026): its sheet names, its column headings, and a voucher's day, type and number on its first line only.
const VOUCHERS = ["Voucher Date", "Voucher Type Name", "Voucher Number", "Ledger Name", "Ledger Amount", "Ledger Amount Dr/Cr", "Voucher Narration", "Cost Allocation for - Cost Centre", "Cost Allocation for - Amount"];
const MONEY = new Set(["Bank Accounts", "Cash-in-Hand"]);

export function tallyWorkbook(month: string, e: EntityFile): Buffer {
  const theirs = (ledger: string) => e.names[ledger] ?? ledger;
  const entries = new Map<string, Entry[]>();
  for (const l of e.lines) entries.set(l.key, [...(entries.get(l.key) ?? []), l]);
  const rows: Cell[][] = [];
  let n = 0;
  for (const lines of entries.values()) {
    n += 1;
    const moved = sum(lines.filter((l) => MONEY.has(l.grp)).map((l) => l.amount));
    const type = moved > 0 ? "Receipt" : moved < 0 ? "Payment" : "Journal";
    const number = `${e.closed ? "CS" : "DRAFT"}-${month.replace("-", "")}-${String(n).padStart(4, "0")}`;
    lines.forEach((l, i) => {
      const first: Cell[] = i ? [null, null, null] : [{ day: l.dated }, type, number];
      const centre = l.business ? [BUSINESSES[l.business].name, Math.abs(l.amount)] : [null, null];
      rows.push([...first, theirs(l.ledger), Math.abs(l.amount), l.amount > 0 ? "Dr" : "Cr", i ? null : l.about, ...centre]);
    });
  }
  // a ledger the accountant has named is in their Tally already, and Tally makes Cash itself: neither is made again
  const fresh = [...new Map(e.lines.filter((l) => l.ledger !== "Cash" && !e.names[l.ledger]).map((l) => [l.ledger, l.grp]))].sort(([a], [b]) => a.localeCompare(b));
  const centres = [...new Set(e.lines.flatMap((l) => (l.business ? [BUSINESSES[l.business].name] : [])))].sort();
  return workbook([
    { name: "Accounting Voucher", rows: [VOUCHERS, ...rows] },
    { name: "Ledger", rows: [["Name", "Group Name"], ...fresh] },
    { name: "Cost Centre", rows: [["Name"], ...centres.map((c) => [c])] },
  ]);
}
