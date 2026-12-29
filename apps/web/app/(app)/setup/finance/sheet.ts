import { dayOfSerial, readWorkbook } from "@/lib/xlsx";
import { records } from "../../fees/upload/rows";

// An expense or a salary sheet, read (ADR 0309). Pure: no I/O. The columns may stand in any order, under any of the names given here, below a title or two;
// what a cell means is worked out here, and whether a row may be saved is the database's own answer (`attempt`).

export type Col = { key: string; label: string; names: string[]; needed?: true; kind?: "money" | "day" | "month"; help: string };
export type Read = { row: number; cells: Record<string, string>; bad?: string };
export const MAX_ROWS = 300;

export const flat = (s: string) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const real = (y: number, m: number, d: number) => {
  const at = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && y < 2100 && at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? at.toISOString().slice(0, 10) : null;
};
const year = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));

/** A day as a sheet writes one: Excel's own number, 5/1/2027 (the day first, as here), 5-Jan-27, 2027-01-05; or null. */
export function dayOf(s: string): string | null {
  const t = s.trim();
  if (/^\d{5}(\.\d+)?$/.test(t)) return dayOfSerial(Number(t));
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (iso) return real(+iso[1], +iso[2], +iso[3]);
  const dmy = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/.exec(t);
  if (dmy) return real(year(dmy[3]), +dmy[2], +dmy[1]);
  const named = /^(\d{1,2})[-/. ]?([a-z]{3})[a-z]*[-/., ]*(\d{4}|\d{2})$/i.exec(t);
  return named ? real(year(named[3]), MONTHS.indexOf(named[2].toLowerCase()) + 1, +named[1]) : null;
}
/** A month: any day of it, "Jan 2027", "Jan-27", "2027-01", "01/2027" → "2027-01"; or null. */
export function monthOf(s: string): string | null {
  const t = s.trim();
  const named = /^([a-z]{3})[a-z]*[-/.,' ]*(\d{4}|\d{2})$/i.exec(t);
  const ym = /^(\d{4})[-/](\d{1,2})$/.exec(t);
  const my = /^(\d{1,2})[-/](\d{4})$/.exec(t);
  const day = named ? real(year(named[2]), MONTHS.indexOf(named[1].toLowerCase()) + 1, 1) : ym ? real(+ym[1], +ym[2], 1) : my ? real(+my[2], +my[1], 1) : dayOf(t);
  return day?.slice(0, 7) ?? null;
}
/** "₹ 1,20,000/-" → "120000.00"; or null. */
export function moneyOf(s: string): string | null {
  const t = s.replace(/₹|\/-|rs\.?|inr|,|\s/gi, "");
  return /^\d{1,10}(\.\d+)?$/.test(t) ? (Math.round(Number(t) * 100) / 100).toFixed(2) : null;
}
const READ = { money: moneyOf, day: dayOf, month: monthOf };
const SAY = { money: "is not an amount", day: "is not a date", month: "is not a month" };

/** The rows under the heading row, numbered as in Excel, or why the file cannot be read. The first sheet that has the needed columns is the one read. */
export function readSheet(name: string, bytes: Buffer, cols: Col[]): { rows: Read[]; sheet: string } | { refused: string } {
  let sheets: { name: string; rows: string[][] }[];
  try {
    sheets = /\.csv$/i.test(name) ? [{ name, rows: records(bytes.toString("utf8")) }] : readWorkbook(bytes);
  } catch {
    return { refused: "This file could not be read. Save it from Excel or Google Sheets as .xlsx or .csv, and try again." };
  }
  const need = cols.filter((c) => c.needed);
  for (const s of sheets) {
    const head = s.rows.slice(0, 25).findIndex((r) => need.every((c) => r.some((x) => c.names.includes(flat(x)))));
    if (head < 0) continue;
    // a heading is read once: the first column that carries one of a field's names
    const at = Object.fromEntries(cols.map((c) => [c.key, s.rows[head].findIndex((x) => c.names.includes(flat(x)))]));
    const rows: Read[] = [];
    s.rows.slice(head + 1).forEach((r, i) => {
      if (r.every((x) => !x.trim())) return;
      const out: Read = { row: head + i + 2, cells: {} };
      for (const c of cols) {
        const raw = (r[at[c.key]] ?? "").trim();
        const read = c.kind && raw ? READ[c.kind](raw) : raw;
        if (read === null) out.bad ??= `${c.label}: “${raw}” ${SAY[c.kind!]}`;
        out.cells[c.key] = read ?? raw;
      }
      if (cols.some((c) => out.cells[c.key])) rows.push(out);
    });
    return rows.length > MAX_ROWS ? { refused: `More than ${MAX_ROWS} rows: split the file.` } : rows.length ? { rows, sheet: s.name } : { refused: "There is no row under the headings." };
  }
  return { refused: `No sheet has the columns ${need.map((c) => c.label).join(", ")}. Give the columns those names, or start from the template.` };
}
