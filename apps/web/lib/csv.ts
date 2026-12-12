// A CSV file, read and written (the bulk uploads, ADR 0151 item 6 and ADR 0220). Pure: no I/O, so a page and the server read a file by the same rules.

/** CSV text to records: quoted fields may hold commas, newlines and "" for a quote; a byte-order mark is dropped. */
export function records(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (t[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    out.push(row);
  }
  return out;
}

/** A cell that a spreadsheet would run as a formula gets a single quote in front; then it is quoted for CSV. */
export const csvCell = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;

/** A header as typed → the column it names: "Kept in", "kept_in" and "Item*" are kept_in, kept_in and item (the engine's `bulk.column`). */
export const columnOf = (h: string) => h.replace(/\*/g, "").trim().toLowerCase().split(/\s+/).filter(Boolean).join("_");

export type FileRow = { row: number; cells: Record<string, string> };

/** The rows of a file under the columns named, numbered as in the file (the header is row 1), or the one reason the whole file is refused: not a
 *  CSV holding every column that must be filled, or more rows than `most`. A blank line is no row. */
export function readRows(text: string, columns: readonly string[], required: readonly string[], most = 500): { rows: FileRow[] } | { refused: string } {
  const notCsv = `This is not a CSV with the columns ${required.join(" and ")}.`;
  if (text.includes("\u0000")) return { refused: notCsv };
  const [head, ...body] = records(text);
  const at = (head ?? []).map(columnOf);
  if (!required.every((h) => at.includes(h))) return { refused: notCsv };
  const rows: FileRow[] = [];
  body.forEach((r, i) => {
    if (r.every((c) => !c.trim())) return;
    rows.push({ row: i + 2, cells: Object.fromEntries(columns.map((c) => [c, at.includes(c) ? (r[at.indexOf(c)] ?? "").trim() : ""])) });
  });
  if (!rows.length) return { refused: "The file has no rows under its header." };
  return rows.length > most ? { refused: `More than ${most} rows: split the file.` } : { rows };
}

/** A file of rows: the header, then each row's cells in the columns' order. */
export const toCsv = (columns: readonly string[], rows: readonly Record<string, string>[]) =>
  `${columns.join(",")}\n${rows.map((r) => columns.map((c) => csvCell(r[c] ?? "")).join(",")).join("\n")}\n`;
