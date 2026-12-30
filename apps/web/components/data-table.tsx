import { classSaid } from "@/lib/grade-said";
import Link from "@/components/link";
import { type Column, TABLE_ROW_LIMIT, alignOf, groupRows, pageOf, visibleColumns } from "@/lib/ux-rules";
import { Card } from "@/components/cards";
import { GradeWords } from "@/components/entity-link";
import { TableFold } from "@/components/table-fold";
import { isValidElement } from "react";
import { type Sized, oneLine, sized, unbroken } from "@/lib/column-width";
import { saidOnce } from "@/lib/same-on-every";
import { StatusChip, rowOf, type Tone } from "@/components/status-chip";
import { SelectBar } from "@/components/select-bar";
import { Tip } from "@/components/tip";

// How the rows past the limit are reached, required so a table that can outgrow the limit cannot be written without a way
// to see the rest: grouped (a week, a class — one table each, the group's own rows capped, `href` to its rest) or paged.
export type More<T> =
  | { by: (row: T) => string; href?: (group: string) => string }
  | { page: number; href: (page: number) => string }
  // the caller read just that page of `of` rows (a database too big to send whole): the rows are the page
  | { page: number; href: (page: number) => string; of: number };

// What a row can carry beyond its cells: data attributes (for a test or a link target), and a row of its own under it,
// full width (an assessment opened to its copies).
// A table that sorts: the column it is sorted by, which way a screen reader says that is ("other" where the order is what
// needs doing first), and the address of the table sorted by another column. The caller does the sorting; every sortable
// heading is a link to it.
export type Sort = { key: string; dir: "ascending" | "descending" | "other"; href: (key: string) => string };

/** Select-many (ADR 0213, P4): a tick in each row and the bar of actions for the ticked rows. `form` is a page-unique id;
 *  each ticked row sends `value(row)` under `name` to the action the bar's button names (a server action through `formAction`,
 *  or the bar's own `action`). `noun` is the row's word, one and many ("paper", "papers"). */
export type Select<T> = { form: string; name: string; value: (row: T) => string; label: (row: T) => string; noun: [string, string]; actions: React.ReactNode; action?: (data: FormData) => void | Promise<void> };

export type RowExtras<T> = { attrs?: (row: T) => Record<string, string>; expand?: (row: T) => React.ReactNode };

/** The rows in groups inside the one table, each under a heading row; those past the limit start closed, with "Show them". */
export type Folds<T> = readonly { key: string; head: React.ReactNode; open: boolean; rows: readonly T[] }[];

// The one table of the site (rule 2): each column as wide as what it holds and never narrower than a word of it, text on the left, numbers on the right, a state in the middle,
// a head that stays at the top while the rows scroll, a row that lights under the pointer; the same head, the same number alignment, the same empty-column hiding (rule 4), at
// most `limit` rows (rule 3) and, on a phone, a list: each row a card, each cell labelled (rule 7, globals.css `table.list`).
// The caller sends the rows with what needs the educator first; this shows the first rows of each group or page.
export function DataTable<T>({
  label,
  columns,
  rows,
  rowKey,
  more,
  limit = TABLE_ROW_LIMIT,
  extras,
  sort,
  dense,
  counted,
  folds,
  tableClass,
  actions: act,
  actionsWidth,
  selected,
  tone,
  wide,
  select,
  like,
}: {
  label: string;
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  /** Paged or grouped (being retired, ADR 0213 rule 12: no pagination). None: every row, in one scrolling table. */
  more?: More<T>;
  limit?: number;
  extras?: RowExtras<T>;
  sort?: Sort;
  /** Less room beside each cell, for a table of many narrow columns (the steps of an assessment). */
  dense?: boolean;
  /** A grouped table: each group's heading carries how many rows it holds (Class educator 4). */
  counted?: boolean;
  folds?: Folds<T>;
  /** A class on the table itself, for a screen whose rows need their own layout (globals.css scopes it to that class). */
  tableClass?: string;
  /** A last cell of small row buttons, faint until the row is under the pointer or chosen. It has no heading of its own (a screen reader hears "Actions"). */
  actions?: (row: T) => React.ReactNode;
  /** The width of the actions cell when its buttons carry words (a CSS length); the icon buttons' room without it. */
  actionsWidth?: string;
  /** A row that is the one chosen (an open panel's): it carries data-selected and takes the highlight. */
  selected?: (row: T) => boolean;
  /** The row's state (a StatusChip's tone): the row is not tinted (ADR 0185); a `lead` column's number takes the colour when it is a problem. A column's own `tone` tints just its cell. */
  tone?: (row: T) => Tone | null | undefined;
  /** The table may take the page's whole width (a question's words, many columns). Without it a table is as wide as its columns read,
   *  never stretched across the page (Nimish, 8 Dec 2026: "don't make these long stretching tables"). */
  wide?: boolean;
  /** The rows of every table stacked with this one (a table a year), when a column is as wide as its words: their columns then line up. */
  like?: readonly T[];
  /** Select-many: a tick per row and a bar of actions for the ticked ones (ADR 0213, P4). */
  select?: Select<T>;
}) {
  // a column of buttons no row has is not drawn (page check, 30 Dec 2026)
  const actions = act && rows.some((r) => act(r)) ? act : undefined;
  const bar = select ? <SelectBar form={select.form} noun={select.noun} action={select.action}>{select.actions}</SelectBar> : null;
  // a column is as wide as what it holds (lib/column-width.ts), read from every row, so the groups of one table line up
  // and one that says the same on every row is said once, above them (lib/same-on-every.ts)
  const every = like ?? (folds ? folds.flatMap((f) => f.rows) : rows);
  // (a page read on its own from the database cannot speak for the rows it does not hold)
  const shown = visibleColumns(columns, rows);
  const { cols: differ, once } = more && "of" in more ? { cols: shown, once: [] } : saidOnce(shown, every);
  const cols = sized(differ, every);
  const alike = once.length ? <p className="b-muted mb-2 text-[length:var(--text-label)]" data-same>On every row: {once.map((o) => (o.words.toLowerCase().includes(o.label.toLowerCase()) ? classSaid(o.words) : `${o.label}: ${classSaid(o.words)}`)).join(" · ")}</p> : null;
  // without a `tone`, a row takes the tone of its state column's StatusChip (every table with a status column, on every screen); grey is no edge
  tone ??= autoTone(cols);
  if (more && "by" in more) {
    const { by, href } = more;
    return (
      <div className="grid gap-4" data-block="DataTable">
        {alike}
        {groupRows(rows, by).map((g) => (
          <section key={g.name} aria-label={g.name}>
            <h3 className="mb-1 text-[length:var(--text-label)]">
              {g.name}
              {counted ? (
                <>
                  {" "}
                  <span className="text-[var(--ink-muted)]">{g.rows.length}</span>
                </>
              ) : null}
            </h3>
            <Grid label={`${label} · ${g.name}`} cols={cols} rows={g.rows.slice(0, limit)} rowKey={rowKey} extras={extras} sort={sort} dense={dense} tableClass={tableClass} actions={actions} actionsWidth={actionsWidth} selected={selected} tone={tone} wide={wide} select={select} />
            {g.rows.length > limit ? (
              <p className="note mt-1">
                {g.rows.length - limit} more in {g.name}
                {href ? (
                  <>
                    {" · "}
                    <Link href={href(g.name)}>Show all →</Link>
                  </>
                ) : null}
              </p>
            ) : null}
          </section>
        ))}
        {bar}
      </div>
    );
  }
  if (folds || !more) return <div data-block="DataTable">{alike}<Grid label={label} cols={cols} rows={rows} folds={folds} rowKey={rowKey} extras={extras} sort={sort} dense={dense} tableClass={tableClass} actions={actions} actionsWidth={actionsWidth} selected={selected} tone={tone} wide={wide} select={select} />{bar}</div>;
  const p =
    "of" in more
      ? { rows: rows.slice(0, limit), page: Math.max(1, more.page), pages: Math.max(1, Math.ceil(more.of / limit)) }
      : pageOf(rows, more.page, Math.max(limit, WHOLE));
  return (
    <div data-block="DataTable">
      {alike}
      <Grid label={label} cols={cols} rows={p.rows} rowKey={rowKey} extras={extras} sort={sort} dense={dense} tableClass={tableClass} actions={actions} actionsWidth={actionsWidth} selected={selected} tone={tone} wide={wide} select={select} />
      {p.pages > 1 ? (
        <nav className="mt-2 flex items-center gap-3 text-[length:var(--text-label)]" aria-label={`${label} pages`}>
          {p.page > 1 ? <Link href={more.href(p.page - 1)} className="chip">← Earlier</Link> : null}
          <span>Page {p.page} of {p.pages}</span>
          {p.page < p.pages ? <Link href={more.href(p.page + 1)} className="chip">Later →</Link> : null}
        </nav>
      ) : null}
      {bar}
    </div>
  );
}

/** A list of up to this many rows is never split into pages (ADR 0213 rule 12: no pagination); past it, it is read this many at a time. */
const WHOLE = 50;
/** The least width of a column with no fixed width, in rem: a question or a name, a few words a line. */
const FREE_COLUMN_REM = 10;
/** The icon-button cell: two 32 px buttons and the room round them. */
const ACTIONS_REM = "5rem";
/** A number cell that holds nothing to act on (0, ₹0, ₹0.00): drawn quiet, so the figures that need someone stand out (ADR 0270). */
const isZero = (v: string | number | null | undefined) => v === 0 || (typeof v === "string" && /^[₹\s]*0(?:\.0+)?$/.test(v.trim()));

/** The tick column's width (blocks.css `table.grid td.pick`), counted in the table's least and fitted widths. */
const PICK_WIDTH = "calc(var(--tap) - var(--space-1))";

/** A free column whose words cannot be read before it is drawn (a picture, a form), in rem. */
const FIT_COLUMN_REM = 18;

function Grid<T>({ label, cols, rows, folds, rowKey, extras, sort, dense, tableClass, actions, actionsWidth = ACTIONS_REM, selected, tone, wide, select }: { label: string; cols: Sized<T>[]; rows: readonly T[]; folds?: Folds<T>; rowKey: (r: T) => string; extras?: RowExtras<T>; sort?: Sort; dense?: boolean; tableClass?: string; actions?: (r: T) => React.ReactNode; actionsWidth?: string; selected?: (r: T) => boolean; tone?: (r: T) => Tone | null | undefined; wide?: boolean; select?: Select<T> }) {
  const span = cols.length + (actions ? 1 : 0) + (select ? 1 : 0);
  const cls = (c: Column<T>) => `a-${alignOf(c)}`;
  // never narrower than its fixed columns plus room for each free one (globals.css reads it from 768 px): narrower, a fixed layout gave
  // the free columns what was left, nothing beside a rail or panel, and a question's words stood one letter a line; now it scrolls in its box
  const free = cols.filter((c) => !c.width && !c.least).length;
  const line = (r: T) => {
    const under = extras?.expand?.(r);
    return [
      <tr key={rowKey(r)} data-selected={selected?.(r) ? "" : undefined} data-tone={tone?.(r) ?? undefined} {...(extras?.attrs?.(r) ?? {})}>
        {select ? (
          <td className="pick" data-label="">
            <input type="checkbox" form={select.form} name={select.name} value={select.value(r)} aria-label={`Choose ${select.label(r)}`} data-pick-row="" />
          </td>
        ) : null}
        {cols.map((c) => (
          <td key={c.key} data-label={c.label} data-tone={c.tone?.(r) ?? undefined} data-empty={!c.cell && (c.value(r) == null || c.value(r) === "") ? "" : undefined} data-zero={c.num && !c.tone?.(r) && isZero(c.value(r)) ? "" : undefined} className={`${cls(c)}${c.num ? " num" : ""}${c.lead ? " lead" : ""}${c.status ? " state" : ""}${c.line ? " line" : ""}${c.phone === false ? " desk" : ""}${c.bare ? " bare" : ""}${c.keep ? " keep" : ""}${unbroken(c.value(r)) ? " unbroken" : oneLine(c.value(r)) ? " date" : ""}`}>
            {c.cell ? c.cell(r) : <Value v={c.value(r)} chips={CLASS_COLUMNS.includes(c.label)} />}
          </td>
        ))}
        {actions ? (
          <td data-label="" className="act">
            <span className="act-row">{actions(r)}</span>
          </td>
        ) : null}
      </tr>,
      under ? (
        <tr key={`${rowKey(r)}|under`} className="under">
          <td colSpan={span}>{under}</td>
        </tr>
      ) : null,
    ];
  };
  // embossed cells sit var(--space-0) apart (globals.css table.grid border-spacing): one gap more than there are columns
  const gaps = `(var(--space-0) * ${cols.length + (select ? 1 : 0) + (actions ? 1 : 0) + 1})`;
  const least = `calc(${[...(select ? [PICK_WIDTH] : []), ...cols.flatMap((c) => (c.least ? [c.least] : [])), ...(actions ? [actionsWidth] : []), `${free * FREE_COLUMN_REM}rem`, gaps].join(" + ")})`;
  // `wide` is for a column nobody can measure (a picture, a form): when every column says its own width the table is their sum, whatever the page
  // asked. Attendance's seven narrow columns were stretched over the page, with 360 px of nothing beside a small line (30 Dec 2026)
  // not wide: the card is as wide as its columns read (a free one its longest line), so a short table never runs across
  // the page, and no table stops short of it while its words wrap
  const measured = cols.every((c) => !c.guessed && (c.width || c.fit));
  const sum = [...(select ? [PICK_WIDTH] : []), ...cols.map((c) => c.width ?? c.fit ?? `${FIT_COLUMN_REM}rem`), ...(actions ? [actionsWidth] : []), gaps, "4px"].join(" + ");
  // (one that asked for the page keeps a sixth more than its words, for what a cell draws beside them: a face, a tag, a button)
  const fit = wide && !measured ? undefined : wide ? `calc((${sum}) * 1.17)` : `calc(${sum})`;
  return (
    // a box that scrolls sideways is reached by the keyboard too: tab to it, then the arrow keys (axe: scrollable-region-focusable)
    <div className="dt-fit" style={fit ? ({ "--table-fit": fit } as React.CSSProperties) : undefined}>
    <Card flush>
      <div className="data-table" tabIndex={0}>
      <table className={`grid list steady${dense ? " dense" : ""}${tableClass ? ` ${tableClass}` : ""}`} aria-label={label} style={{ "--table-least": least } as React.CSSProperties}>
        <colgroup>
          {select ? <col className="pick" /> : null}
          {cols.map((c) => (
            <col key={c.key} style={c.width ? { width: c.width } : undefined} />
          ))}
          {actions ? <col style={{ width: actionsWidth }} /> : null}
        </colgroup>
        <thead>
          <tr>
            {select ? (
              <th scope="col" className="pick">
                <input type="checkbox" form={select.form} aria-label={`Choose every ${select.noun[0]} shown`} data-pick-all="" />
              </th>
            ) : null}
            {cols.map((c) => (
              <th key={c.key} scope="col" className={`${cls(c)}${c.num ? " num" : ""}${c.width || c.least ? "" : " free"}`} style={!c.width && c.least ? { minWidth: c.least } : undefined} aria-sort={sort && c.sortable && c.key === sort.key ? sort.dir : undefined}>
                {sort && c.sortable ? (
                  <Link href={sort.href(c.key)} className={`no-underline ${c.key === sort.key ? "text-[var(--ink)]" : "text-inherit"}`}>
                    {c.label}
                    {c.key === sort.key ? " ▾" : ""}
                  </Link>
                ) : (
                  // a column of buttons is never left without a heading (page check 14): one with nothing of its own to say is Actions
                  c.label || (rows.some((r) => c.value(r)) || !rows.length ? "" : "Actions")
                )}
                {c.tip ? <Tip term={c.label}>{c.tip}</Tip> : null}
              </th>
            ))}
            {actions ? (
              <th scope="col" className="act">
                Actions
              </th>
            ) : null}
          </tr>
        </thead>
        {folds ? (
          folds.map((f) => (
            <TableFold key={f.key} head={f.head} open={f.open} span={span}>
              {f.rows.flatMap(line)}
            </TableFold>
          ))
        ) : (
          <tbody>{rows.flatMap(line)}</tbody>
        )}
      </table>
      </div>
    </Card>
    </div>
  );
}

// A cell with nothing in it says so, quietly, so a row never has a hole in it; a column of nothing is not drawn at all.
// `chips`: a class or a grade wears its stage in every table (ADR 0279), several as several chips; a name whose stage is not known stays words.
const CLASS_COLUMNS = ["Class", "Grade", "Classes"];
function Value({ v, chips }: { v: string | number | null | undefined; chips?: boolean }) {
  if (chips && typeof v === "string" && v) return <GradeWords words={v} />;
  return v == null || v === "" ? <span className="text-[var(--ink-muted)]">—</span> : <>{v}</>;
}

/** The tone of a row read from its first state column's chip, when that cell is a StatusChip: so every table that shows a state leads each row with it. */
function autoTone<T>(cols: readonly Column<T>[]): ((row: T) => Tone | undefined) | undefined {
  const col = cols.find((c) => c.status && c.cell);
  if (!col) return undefined;
  return (row) => {
    const el = col.cell!(row);
    if (!isValidElement<{ state: Parameters<typeof rowOf>[0] }>(el) || el.type !== StatusChip) return undefined;
    const t = rowOf(el.props.state).tone;
    return t === "quiet" ? undefined : t;
  };
}
