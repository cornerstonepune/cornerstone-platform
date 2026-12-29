// The bulk payment file, read and checked (SO-fee-upload, ADR 0151 item 6). Pure: no I/O, so the page and the server run the same rules.

export const COLUMNS = ["family", "amount", "paid_on", "child", "mode", "reference", "bank"] as const;
export type Cells = Record<(typeof COLUMNS)[number], string>;
export type Raw = { row: number } & Cells;
export type Fam = { id: string; no: number; parents: { first: string; last: string }[]; kids: { first: string; last: string; grade: string }[] };
export type Option = { id: string; label: string };
export type Kind = "ready" | "pick" | "already" | "no";
export type Checked = { row: number; cells: Cells; kind: Kind; why?: string; amount?: string; paidOn?: string; route?: string; options: Option[]; goes?: string };

export const NOT_CSV = "This is not a CSV with the columns family, amount and paid_on.";
export const TOO_MANY = "More than 500 rows: split the file.";
const MAX_ROWS = 500;

/** CSV text to records: quoted fields may hold commas, newlines and "" for a quote. */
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
    }
    else if (c === "\n" || c === "\r") {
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

/** The rows of the file, numbered as in the file (the header is row 1), or the one reason the whole file is refused. */
export function readFile(text: string): { rows: Raw[] } | { refused: string } {
  if (text.includes("\u0000")) return { refused: NOT_CSV };
  const [head, ...body] = records(text);
  const at = (head ?? []).map((h) => h.trim().toLowerCase());
  if (!["family", "amount", "paid_on"].every((h) => at.includes(h))) return { refused: NOT_CSV };
  const rows: Raw[] = [];
  body.forEach((r, i) => {
    if (r.every((c) => !c.trim())) return;
    const get = (name: string) => (r[at.indexOf(name)] ?? "").trim();
    rows.push({ row: i + 2, ...(Object.fromEntries(COLUMNS.map((c) => [c, at.includes(c) ? get(c) : ""])) as Cells) });
  });
  return rows.length > MAX_ROWS ? { refused: TOO_MANY } : { rows };
}

const flat = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** The families a family cell (and a child cell, if any) names: the family's number (F12), a parent's last name or full name, or a child's full name. */
export function matching(fams: Fam[], family: string, child: string): Fam[] {
  const f = flat(family);
  const c = flat(child);
  const no = /^f\s?(\d+)$/.exec(f); // its permanent number names one family (ADR 0305)
  return fams.filter(
    (x) =>
      f !== "" &&
      (no ? x.no === Number(no[1]) : [...x.parents.flatMap((p) => [p.last, `${p.first} ${p.last}`]), ...x.kids.map((k) => `${k.first} ${k.last}`)].some((n) => flat(n) === f)) &&
      (!c || x.kids.some((k) => flat(k.first) === c)),
  );
}

/** "25,000", "₹ 25000.5" → "25000.50"; null when it is not a number above 0. */
export function amountOf(s: string): string | null {
  const t = s.replace(/[₹,\s]/g, "");
  return /^\d{1,10}(\.\d{1,2})?$/.test(t) && Number(t) > 0 ? Number(t).toFixed(2) : null;
}

/** DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD → ISO; or why not. `today` is the school's today, ISO. */
export function dateOf(s: string, today: string): { iso: string } | { why: string } {
  const m = /^(\d{1,2})([-/])(\d{1,2})\2(\d{4})$/.exec(s.trim());
  const [y, mo, d] = m ? [m[4], m[3], m[1]] : (/^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim()) ?? []).slice(1);
  const iso = y ? `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}` : "";
  const at = new Date(`${iso}T00:00:00Z`);
  if (!iso || y < "2000" || isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== iso) return { why: "The date is not a date" };
  return iso > today ? { why: "The date is after today" } : { iso };
}

function modeOf(mode: string, reference: string): { route: string } | { why: string } {
  const route = mode.trim().toLowerCase() || "transfer";
  if (!["transfer", "cheque", "cash"].includes(route)) return { why: "The mode is not transfer, cheque or cash" };
  if (route === "cheque" && !reference.trim()) return { why: "A cheque needs its number" };
  if (route === "cash" && !reference.trim()) return { why: "Cash needs its receipt number" };
  if (route === "transfer" && !reference.trim()) return { why: "A transfer needs its reference (UTR)" };
  return { route };
}

const first = (f: Fam) => f.parents[0];
const kids = (f: Fam) => f.kids.map((k) => k.first).join(", ");
const label = (f: Fam) => `${[first(f)?.first, first(f)?.last].filter(Boolean).join(" ") || "Family"} · ${f.kids.map((k) => `${k.first} (${k.grade})`).join(", ")}`;

/** One row against the families: what kind it is, and the cleaned values when it can be saved. Repeats are marked by `markRepeats`. */
export function judge(r: Raw, fams: Fam[], today: string): Checked {
  const base = { row: r.row, cells: r, options: [] as Option[] };
  const found = matching(fams, r.family, r.child);
  const no = (why: string): Checked => ({ ...base, kind: "no", why });
  if (!found.length) return no(`No family or child called ${r.family}`);
  const amount = amountOf(r.amount);
  if (!amount) return no("The amount is not a number above 0");
  const date = dateOf(r.paid_on, today);
  if ("why" in date) return no(date.why);
  const mode = modeOf(r.mode, r.reference);
  if ("why" in mode) return no(mode.why);
  const options = found.map((f) => ({ id: f.id, label: label(f) }));
  const one = found.length === 1;
  return { ...base, kind: one ? "ready" : "pick", amount, paidOn: date.iso, route: mode.route, options, goes: one ? `${first(found[0])?.last ?? "Family"} family · ${kids(found[0])}` : undefined };
}

export const keyOf = (family: string, c: { amount: string; paidOn: string; reference: string }) => [family, c.amount, c.paidOn, c.reference].join("|");

/** A family and a bank reference, trimmed and in any case. */
export const refKey = (family: string, reference: string) => `${family}|${reference.trim().toUpperCase()}`;

/** The rows, by number, whose transfer reference is already another family's: on a saved payment (`taken`, as `refKey`) or an earlier row (ADR 0304). `to` is each row's family. */
export function twins(rows: { row: number; to: string; route?: string; reference: string }[], taken: Set<string>): Set<number> {
  const at = new Map<string, Set<string>>();
  const out = new Set<number>();
  for (const r of rows) {
    if (!r.to || r.route !== "transfer" || !r.reference.trim()) continue;
    const families = at.get(refKey("", r.reference)) ?? new Set<string>();
    if (taken.has(refKey(r.to, r.reference)) || [...families].some((f) => f !== r.to)) out.add(r.row);
    at.set(refKey("", r.reference), families.add(r.to));
  }
  return out;
}

/** A cell that a spreadsheet would run as a formula gets a single quote in front; then it is quoted for CSV. */
export const csvCell = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;

/** A one-family row with the same amount, date and reference as a recorded payment (`recorded`, as `keyOf`) or an earlier row becomes "Already recorded?". */
export function markRepeats(rows: Checked[], recorded: Set<string>): Checked[] {
  const seen = new Set<string>();
  return rows.map((r) => {
    if (r.options.length !== 1 || !r.amount) return r;
    const k = keyOf(r.options[0].id, { amount: r.amount, paidOn: r.paidOn!, reference: r.cells.reference });
    const again = recorded.has(k) || seen.has(k);
    seen.add(k);
    return again ? { ...r, kind: "already", why: "Same amount, date and reference as a payment already recorded or an earlier row" } : r;
  });
}
