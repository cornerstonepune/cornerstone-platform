// An Excel workbook from plain rows, for a file another program reads (the Tally file, ADR 0288): text, numbers and days, no formulas and no looks.
// An .xlsx is a zip of a few XML files; node:zlib packs it, so no library is needed. `readWorkbook` reads one back as text (an expense or salary sheet, ADR 0309). Pure: no I/O.
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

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

const UNPACKED = 40 * 1024 * 1024;
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (name ? (NAMED[name] ?? all) : String.fromCodePoint(Math.min(parseInt(hex ?? dec, hex ? 16 : 10), 0x10ffff))));
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
/** The text in a shared or an inline string: its runs joined, without the reading aids of East Asian text. */
const words = (s: string) => [...s.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => plain(m[1])).join("");

/** The files in a zip, each unpacked when asked for. Throws when it is not a zip. */
function unzip(b: Buffer): (name: string) => string {
  const end = b.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  if (end < 0) throw new Error("not a zip");
  const at = new Map<string, { from: number; size: number; packed: boolean }>();
  for (let i = 0, p = b.readUInt32LE(end + 16); i < b.readUInt16LE(end + 10); i++) {
    const [name, extra, note] = [28, 30, 32].map((o) => b.readUInt16LE(p + o));
    at.set(b.toString("utf8", p + 46, p + 46 + name), { from: b.readUInt32LE(p + 42), size: b.readUInt32LE(p + 20), packed: b.readUInt16LE(p + 10) === 8 });
    p += 46 + name + extra + note;
  }
  return (name) => {
    const f = at.get(name);
    if (!f) return "";
    const start = f.from + 30 + b.readUInt16LE(f.from + 26) + b.readUInt16LE(f.from + 28);
    const raw = b.subarray(start, start + f.size);
    return (f.packed ? inflateRawSync(raw, { maxOutputLength: UNPACKED }) : raw).toString("utf8");
  };
}

/** Every sheet that is not hidden, as rows of text; a row and a cell stand where they stand in Excel. A day is Excel's number for it (`dayOfSerial`). Throws when it is not an .xlsx. */
export function readWorkbook(b: Buffer): { name: string; rows: string[][] }[] {
  const file = unzip(b);
  const book = file("xl/workbook.xml");
  if (!book) throw new Error("not a workbook");
  const targets = new Map([...file("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\s[^>]*>/g)].map(([r]) => [attr(r, "Id"), attr(r, "Target") ?? ""]));
  const shared = [...file("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => words(m[1] ?? ""));
  return [...book.matchAll(/<sheet\s[^>]*>/g)].filter(([s]) => (attr(s, "state") ?? "visible") === "visible").map(([s]) => {
    const target = targets.get(attr(s, "r:id")) ?? "";
    const rows: string[][] = [];
    for (const [, tag, body] of file(target.startsWith("/") ? target.slice(1) : `xl/${target}`).matchAll(/<row\b([^>]*[^/])?>([\s\S]*?)<\/row>/g)) {
      const y = Number(attr(tag ?? "", "r") ?? rows.length + 1) - 1;
      if (!(y >= 0 && y < 1_048_576)) continue;
      const cells: string[] = [];
      for (const [, about, inner] of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /^[A-Z]{1,3}/.exec(attr(about, "r") ?? "")?.[0];
        const x = ref ? [...ref].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : cells.length;
        const v = /<v(?:\s[^>]*)?>([^<]*)<\/v>/.exec(inner ?? "")?.[1] ?? "";
        const kind = attr(about, "t");
        cells[x] = kind === "s" ? (shared[Number(v)] ?? "") : kind === "inlineStr" ? words(inner ?? "") : kind === "e" ? "" : plain(v);
      }
      rows[y] = Array.from(cells, (c) => c ?? "");
    }
    return { name: plain(attr(s, "name") ?? ""), rows: Array.from(rows, (r) => r ?? []) };
  });
}
/** Excel's number for a day, back to the day ("2027-01-05"). */
export const dayOfSerial = (n: number) => new Date((Math.floor(n) - 25_569) * 86_400_000).toISOString().slice(0, 10);
