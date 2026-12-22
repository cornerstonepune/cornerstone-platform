// An Excel workbook from plain rows, for a file another program reads (the Tally file, ADR 0288): text, numbers and days, no formulas and no looks.
// An .xlsx is a zip of a few XML files; node:zlib packs it, so no library is needed. Pure: no I/O.
import { crc32, deflateRawSync } from "node:zlib";

export type Cell = string | number | { day: string } | null;
export type Sheet = { name: string; rows: Cell[][] };

// A character XML cannot hold (a control character) is dropped, or Excel calls the whole file broken.
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Excel's number for a day: days since 30 December 1899. */
const serial = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000) + 25_569;
const column = (i: number): string => (i < 26 ? "" : column(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function sheetXml({ rows }: Sheet): string {
  const cell = (c: Cell, at: string, bold: boolean) => {
    if (c === null || c === "") return "";
    if (typeof c === "number") return `<c r="${at}"><v>${c}</v></c>`;
    if (typeof c === "object") return `<c r="${at}" s="1"><v>${serial(c.day)}</v></c>`;
    return `<c r="${at}"${bold ? ' s="2"' : ""} t="inlineStr"><is><t xml:space="preserve">${xml(c)}</t></is></c>`;
  };
  const body = rows.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => cell(c, `${column(x)}${y + 1}`, y === 0)).join("")}</row>`).join("");
  const wide = (rows[0] ?? []).map((_, x) => `<col min="${x + 1}" max="${x + 1}" width="24" customWidth="1"/>`).join("");
  return `${HEAD}<worksheet xmlns="${MAIN}">${wide ? `<cols>${wide}</cols>` : ""}<sheetData>${body}</sheetData></worksheet>`;
}

/** The files as one zip. */
function zip(files: [string, string][]): Buffer {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const [name, text] of files) {
    const raw = Buffer.from(text);
    const packed = deflateRawSync(raw);
    const label = Buffer.from(name);
    const about = Buffer.alloc(26);
    // version 2.0, no flags, deflate, 1 January 1980, then the checksum and the sizes
    [20, 0, 8, 0, 0x21].forEach((n, i) => about.writeUInt16LE(n, i * 2));
    [crc32(raw), packed.length, raw.length].forEach((n, i) => about.writeUInt32LE(n, 10 + i * 4));
    about.writeUInt16LE(label.length, 22);
    parts.push(Buffer.from("PK\x03\x04", "latin1"), about, label, packed);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    index.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), about, tail, label);
    at += 30 + label.length + packed.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}

export function workbook(sheets: Sheet[]): Buffer {
  const n = sheets.map((_, i) => i + 1);
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const styles = `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\-mm\\-yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3">${[[0, 0, ""], [164, 0, ' applyNumberFormat="1"'], [0, 1, ' applyFont="1"']].map(([f, b, on]) => `<xf numFmtId="${f}" fontId="${b}" fillId="0" borderId="0" xfId="0"${on}/>`).join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  return zip([
    ["[Content_Types].xml", `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${n.map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="${type}.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${n.map((i) => `<Relationship Id="rId${i}" Type="${RELS}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join("")}<Relationship Id="rId${n.length + 1}" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", styles],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]);
}
