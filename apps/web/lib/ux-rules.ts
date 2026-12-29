// The rules every page of the educator's site is held to (docs/ux-rules.md, goals/uxf-ux-foundation.yaml). One place for
// the numbers, so the blocks and the tests that fail the build read the same ones.

/** Rule 3: no long tables. A table shows at most this many rows; more are grouped or paged. */
export const TABLE_ROW_LIMIT = 10;
/** Rule 4: the line under a page's title says what the page is for, in one breath. */
export const PURPOSE_MAX = 140;

/** The bar (docs/ux-rules.md rule 11, UI-13): 60 px high (ADR 0306, Uptimo's bar), every control in it a tap tall (44 px under a thumb, 36 px
 *  with a mouse), the search a compact field. The school's logo in it is 40 px high, the most that keeps a quarter of its height clear above
 *  and below (docs/frontend/SPEC.md "The logo"; Nimish, 11 Nov 2026: "make the Cornerstone logo bigger"). */
export const BAR_HEIGHT_PX = 60;
export const BAR_LOGO_PX = 40;
export const TOP_BAR_MIN_PX = 36;
export const SEARCH_PX = 240;

/** A table of more rows than this has a filter row above it (rule 9). */
export const FILTER_FROM_ROWS = 6;

/** A cell that says nothing: nothing, a dash, or a zero. A column made only of these is not shown (rule 4). */
export function isEmptyCell(v: unknown): boolean {
  if (v == null || v === false) return true;
  const s = String(v).trim();
  return s === "" || /^[-–—]$/.test(s) || /^0+([.,]0+)?$/.test(s);
}

export type Column<T> = {
  key: string;
  label: string;
  /** What the cell holds, as a value: emptiness is read from this, not from what is drawn. */
  value: (row: T) => string | number | null | undefined;
  /** How it is drawn, when more than the value (a link, a chip). */
  cell?: (row: T) => React.ReactNode;
  /** A number: right-aligned, heading and cells. */
  num?: boolean;
  /** A state (a StatusChip): centred, heading and cells. Everything else is text, on the left. */
  status?: boolean;
  /** A fixed width, in a CSS length ("9rem"): every table of a kind draws a column the same width. */
  width?: string;
  /** A heading that sorts the table (needs the table's `sort`): a link, and the sorted column says so. */
  sortable?: boolean;
  /** The number that matters in the row (a balance, a shortfall): weight 600, in the row's state colour when it is a problem (DataTable `tone`). */
  lead?: boolean;
  /** Shown even when every row is empty: a column the educator acts in. */
  keep?: boolean;
  /** Conditional formatting: this cell, and only this one, is tinted with the state it names (never the whole row; ADR 0185). */
  tone?: (row: T) => "act" | "wait" | "ok" | null | undefined;
  /** A school word in the heading explained in place (ADR 0213, P10): drawn as a Tip after the label. */
  tip?: React.ReactNode;
  /** On a phone card the cell takes the card's whole line, not half of it: a long sentence (a skill a child learns) squeezed into half a card
   *  ran to eight lines and made the list five phone screens long (live, 10 Dec 2026). */
  line?: boolean;
  /** Left off a phone card (still in the row's own page and on a laptop): a value the same on almost every row (a skill's levels) costs a line per card. */
  phone?: false;
  /** On a phone card the value stands without its label: a sentence that is its own link (a skill) needs no "Skill" line above it. */
  bare?: boolean;
};

export function visibleColumns<T>(columns: readonly Column<T>[], rows: readonly T[]): Column<T>[] {
  return columns.filter((c) => c.keep || rows.length === 0 || rows.some((r) => !isEmptyCell(c.value(r))));
}

/** The rows of page `page` (from 1) of `limit`, and how many pages there are. */
export function pageOf<T>(rows: readonly T[], page: number, limit = TABLE_ROW_LIMIT) {
  const pages = Math.max(1, Math.ceil(rows.length / limit));
  const at = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  return { rows: rows.slice((at - 1) * limit, at * limit), page: at, pages };
}

/** Rows in the order given, kept in groups in order of first appearance: the caller sorts what needs the educator first. */
export function groupRows<T>(rows: readonly T[], group: (r: T) => string): { name: string; rows: T[] }[] {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(group(r), [...(out.get(group(r)) ?? []), r]);
  return [...out].map(([name, rs]) => ({ name, rows: rs }));
}

/** The alignment of a column, one rule for the whole site: text left, numbers right, a state centred. */
export const alignOf = (c: Pick<Column<unknown>, "num" | "status">): "left" | "right" | "center" => (c.num ? "right" : c.status ? "center" : "left");
