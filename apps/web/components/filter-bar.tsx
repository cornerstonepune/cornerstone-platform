"use client";

import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { Card } from "@/components/cards";
import { classSaid } from "@/lib/grade-said";
import { StateDot, type Tone } from "@/components/status-chip";

// The one filter row over every table (docs/ux-rules.md, rule 9): dropdown filters, a compact search, the filters that
// are on shown beside them with a × each, and one click to clear them all. In the same place on every page, between the
// page's heading and its table. It is a plain GET form: the filters are in the address, so a filtered list can be sent to
// a colleague, and a page needs no script of its own. Choosing a dropdown shows the result at once. One row (page charter A4): the first
// `shown` dropdowns sit in it and the rest wait behind "More filters", which says how many of them are on; a phone may wrap the row.
export type Filter = {
  name: string;
  label: string;
  /** The chosen value, if any. */
  value?: string;
  /** The words for "no filter": "Every class". */
  all: string;
  options: readonly (readonly [string, string])[];
  /** Always one of the options (a page of one class at a time): no "all" choice, and nothing to take off. */
  required?: boolean;
  /** The value is the page's own starting choice (a grade the page opens on), not one the person made: it keeps its "all" choice and shows no chip. */
  starting?: boolean;
  /** The options in labelled groups (a Live and a Planning list): each group names option values from `options`; one in no group follows them. */
  groups?: readonly { label: string; values: readonly string[] }[];
};

/** One choice of a segmented control: its words, how many rows it holds, and the state its dot is drawn in (none: no dot). */
export type Segment = { value: string; label: string; count?: number; state?: Tone; /** Its drawing in its own colour (a paper's type), before its words. */ mark?: ReactNode };
/** A segmented control (as DS-kit .seg): the few choices a list is cut by (All, To do, Done) as one pill-shaped switch, each with its count and a state dot.
 *  `value` is the chosen one ("" or none: `all`). It is a set of links, so the choice is in the address like every other filter.
 *  Without `all` one choice is always on (a grade at a time). Several segmented controls (grade, then stage, then topic) are filter tags
 *  with counts over ONE table (Nimish, 10 Dec 2026: "summaries are filter tags with counts"): the first sits in the row, each other on a line of its own. */
export type Segments = {
  name: string;
  label: string;
  all?: Segment;
  options: readonly Segment[];
  value?: string;
  /** Drawn as one dropdown with its counts in its list once there are more than PICK_FROM: a grade, a class or a role, of which a school has ten and a person
   *  wants one (ADR 0295). The states a list is cut by (Late, To check) stay tags. */
  pick?: boolean;
};
const SEG_STATE: Record<Tone, string> = { ok: "ok", wait: "wait", act: "late", quiet: "quiet" };

/** The dropdowns a filter row shows before "More filters" (page charter A4: one row). */
export const FILTERS_IN_ROW = 3;

/** As many choices as are still read at a glance; an educator's two or three classes stay tags. */
export const PICK_FROM = 4;
/** The most letters a line of tags holds on a laptop beside the open menu: past it the strip was cut at the page's edge (page check 85). */
const LINE_OF_TAGS = 150;
const letters = (s: Segments) => [...(s.all ? [s.all] : []), ...s.options].reduce((n, o) => n + o.label.length + 6, 0);
const isPick = (s: Segments) => s.options.length > PICK_FROM && (!!s.pick || letters(s) > LINE_OF_TAGS);
const COUNTED = / · [\d,]+$/;
const counted = (s: Segment) => (s.count == null ? s.label : `${s.label} · ${s.count.toLocaleString("en-IN")}`);
/** A set of tags as a dropdown (`pick`): each choice still says how many rows it holds. */
const asFilter = (s: Segments): Filter => ({
  name: s.name, label: s.label, value: s.value && s.value !== s.all?.value ? s.value : undefined,
  all: s.all ? counted(s.all) : "", required: !s.all, options: s.options.map((o) => [o.value, counted(o)] as const),
});

export function FilterBar({
  action,
  filters: asked,
  search,
  keep = {},
  shown: inRow = FILTERS_IN_ROW,
  wrap: wrapAsked,
  segments,
  inline,
  unboxed,
}: {
  /** The page's own path. */
  action: string;
  filters: readonly Filter[];
  search?: { name: string; value?: string; placeholder: string; label?: string; /** Room for a longer placeholder. */ wide?: boolean };
  /** What the page keeps while filtering (a chosen week, a tab) and never shows as a filter. */
  keep?: Record<string, string | undefined>;
  /** How many dropdowns sit in the row before "More filters". */
  shown?: number;
  /** A phone wraps the row onto more lines instead of scrolling it sideways. */
  wrap?: boolean;
  /** A segmented control at the start of the row; more than one: the rest each on a line under it. */
  segments?: Segments | readonly Segments[];
  /** Several segmented controls side by side in the one row, each under its label, wrapping only when the screen is narrow (instead of one a line). */
  inline?: boolean;
  /** Only the row itself, no box round it (it sits in a page's own bar beside its action). */
  unboxed?: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  const given: readonly Segments[] = !segments ? [] : "name" in segments ? [segments as Segments] : (segments as readonly Segments[]);
  const segs = given.filter((s) => !isPick(s));
  const picks = given.filter(isPick).map(asFilter);
  const filters = [...picks, ...asked];
  const shown = picks.length + inRow;
  // a second row of tags (each on its own line) never joins a phone's one sideways strip: there it sat beside the first row, the card
  // as tall as the wrapped second row and the first row floating in its middle (live Families at 390, 18 Dec). Each row scrolls itself.
  const stacked = !inline && segs.length > 1;
  const wrap = wrapAsked || inline || stacked; // side-by-side controls wrap on a narrow screen rather than scroll
  const on = [
    ...filters.flatMap((f) =>
      f.value && !f.required && !f.starting ? [{ name: f.name, label: `${f.label}: ${classSaid((f.options.find(([v]) => v === f.value)?.[1] ?? f.value).replace(COUNTED, ""))}` }] : [],
    ),
    ...(search?.value ? [{ name: search.name, label: `Search: “${search.value}”` }] : []),
  ];
  const href = (without: string[], pick?: [string, string]) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(keep)) if (v) q.set(k, v);
    for (const sg of segs) if (sg.value && !without.includes(sg.name)) q.set(sg.name, sg.value);
    if (pick) q.delete(pick[0]);
    if (pick?.[1]) q.set(pick[0], pick[1]);
    for (const f of filters) if (f.value && !without.includes(f.name)) q.set(f.name, f.value);
    if (search?.value && !without.includes(search.name)) q.set(search.name, search.value);
    const s = q.toString();
    return s ? `${action}?${s}` : action;
  };
  // One slim bar (13 Nov 2026, "the filters look crowded"): each filter a pill chip with its label inside it, the search at the end of the
  // same bar, and the space below it a block's gap, so the list under it never touches it.
  const chip =
    "relative inline-flex max-w-full min-w-0 items-center gap-[var(--space-1)] rounded-[var(--radius-control)] bg-[var(--panel)] pl-[var(--space-2)] pr-[var(--space-1)] text-[length:var(--text-secondary)] text-[var(--ink-muted)] has-[select[data-chosen]]:bg-[var(--action-soft)] has-[select[data-chosen]]:text-[var(--action-soft-ink)] shadow-[inset_0_0_0_1px_var(--line-button)] transition-shadow duration-[var(--motion-fast)] ease-[var(--motion-ease)] hover:shadow-[inset_0_0_0_1px_var(--line-control)]";
  const bare =
    "min-h-[var(--tap)] min-w-0 max-w-48 text-ellipsis cursor-pointer rounded-[var(--radius-pill)] border-0 bg-transparent pr-[var(--space-1)] text-[length:var(--text-secondary)] font-semibold text-[var(--ink)] outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--focus)]";
  const moreOn = filters.slice(shown).filter((f) => f.value && !f.required && !f.starting).length;
  // the search sits at the end of the first line, or of the second when tags take a line of their own; alone, it is where the page starts
  const alone = !segs.length && !filters.length;
  const searchBox = search ? (
          <label className={`relative flex items-center max-md:ml-0 ${alone ? "" : "ml-auto"}`}>
            <span className="sr-only">{search.label ?? "Search the list"}</span>
            <svg
              width="15"
              height="15"
              viewBox="0 0 16 16"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              className="pointer-events-none absolute left-3 text-[var(--ink-muted)]"
            >
              <circle cx="7" cy="7" r="4.6" />
              <path d="M10.6 10.6L14 14" />
            </svg>
            <input
              data-filter=""
              type="search"
              name={search.name}
              defaultValue={search.value ?? ""}
              placeholder={search.placeholder}
              autoComplete="off"
              className={`min-h-[var(--tap)] ${search.wide ? "w-72" : search.placeholder.length > 16 ? "w-60" : "w-48"} max-w-full rounded-[var(--radius-control)] border border-[var(--line-button)] bg-[var(--ground)] pr-[var(--space-3)] pl-9 text-[length:var(--text-secondary)] text-[var(--ink)] transition-[width,border-color] duration-[var(--motion-fast)] ease-[var(--motion-ease)] placeholder:text-[var(--ink-muted)] focus:w-72 focus:border-[var(--ink)] outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--focus)]`}
            />
          </label>
  ) : null;
  const seg = (sg: Segments) => {
    const opts = sg.all ? [sg.all, ...sg.options] : sg.options;
    const cur = sg.all && sg.value === sg.all.value ? "" : (sg.value ?? "");
    return (
      <div data-segments={sg.name} role="group" aria-label={sg.label} className="b-seg max-w-full min-w-0 overflow-x-auto">
        {opts.map((o, i) => {
          const v = sg.all && i === 0 ? "" : o.value;
          return (
            <Link key={o.value || "all"} href={href([], [sg.name, v])} aria-current={cur === v ? "true" : undefined} data-seg={v || "all"} data-state={o.state ? SEG_STATE[o.state] : undefined}>
              {o.state ? <StateDot /> : null}
              {o.mark}
              {classSaid(o.label)}
              {o.count != null ? <b>{o.count.toLocaleString("en-IN")}</b> : null}
            </Link>
          );
        })}
      </div>
    );
  };
  const drop = (f: Filter) => (
    <label key={f.name} className={chip}>
      {/* on a phone the choice says it ("Every class"): its label is for a screen reader */}
      <span className="whitespace-nowrap max-md:sr-only">{f.label}</span>
      <select key={`${f.name}=${f.value ?? ""}`} data-filter="" data-chosen={f.value ? "" : undefined} name={f.name} defaultValue={f.value ?? ""} onChange={() => form.current?.requestSubmit()} className={bare}>
        {f.required ? null : <option value="">{f.all}</option>}
        {f.groups
          ? [
              ...f.groups.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {f.options
                    .filter(([v]) => g.values.includes(v))
                    .map(([v, words]) => (
                      <option key={v} value={v}>
                        {classSaid(words)}
                      </option>
                    ))}
                </optgroup>
              )),
              ...f.options
                .filter(([v]) => !f.groups!.some((g) => g.values.includes(v)))
                .map(([v, words]) => (
                  <option key={v} value={v}>
                    {classSaid(words)}
                  </option>
                )),
            ]
          : f.options.map(([v, words]) => (
              <option key={v} value={v}>
                {classSaid(words)}
              </option>
            ))}
      </select>
    </label>
  );
  return (
    <section data-block="FilterBar" data-filterbar data-bare={unboxed ? "" : undefined} aria-label="Filters" className="mb-[var(--space-3)] min-w-0 max-w-full">
      <Card
        as="form"
        compact
        ref={form}
        action={action}
        method="get"
        role="search"
        className={`flex flex-wrap items-center gap-[var(--space-2)] ${wrap ? "" : "max-[700px]:flex-nowrap max-[700px]:overflow-x-auto [&>*]:shrink-0"}`}
      >
        {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
        {segs.map((sg) => (sg.value ? <input key={sg.name} type="hidden" name={sg.name} value={sg.value} /> : null))}
        {inline
          ? segs.map((sg) => (
              <div key={sg.name} className="flex min-w-0 max-w-full flex-wrap items-center gap-[var(--space-2)]">
                <span className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">{sg.label}</span>
                {seg(sg)}
              </div>
            ))
          : segs[0]
            ? seg(segs[0])
            : null}
        {/* on a phone the choices sit in one row that slides, not a stack of lines */}
        {wrap ? <div className="contents max-md:flex max-md:max-w-full max-md:min-w-0 max-md:gap-[var(--space-2)] max-md:overflow-x-auto max-md:[&>*]:shrink-0">{filters.slice(0, shown).map(drop)}</div> : filters.slice(0, shown).map(drop)}
        {filters.length > shown ? (
          // closed: one button, as tall as the row's dropdowns (stretched to the line). Open (as it stands while one of its filters is on):
          // a line of its own under the row, its dropdowns beside the button, in the page's flow, so it never lies over the list below
          <details data-more-filters className="flex flex-wrap items-center gap-[var(--space-2)] max-md:order-last [&[open]]:basis-full" open={moreOn > 0 || undefined}>
            <summary className="inline-flex min-h-[var(--tap)] cursor-pointer items-center gap-[var(--space-1)] whitespace-nowrap rounded-[var(--radius-pill)] px-[var(--space-3)] text-[length:var(--text-label)] font-semibold text-[var(--ink)] hover:bg-[var(--surface)]">
              More filters{moreOn ? ` (${moreOn} on)` : ""}
            </summary>
            <div className="flex min-w-0 flex-wrap items-center gap-[var(--space-2)]">
              {filters.slice(shown).map(drop)}
            </div>
          </details>
        ) : null}
        {segs.length < 2 || inline ? searchBox : null}
        {(inline ? [] : segs.slice(1)).map((sg, i) => (
          <div key={sg.name} data-row data-on={sg.value ? "" : undefined} className="flex min-w-0 max-w-full basis-full flex-wrap items-center gap-[var(--space-2)] max-md:contents">
            {/* on a phone the choices say it, the row is named for a screen reader, and the search and More filters share its last line */}
            <span className="text-[length:var(--text-secondary)] text-[var(--ink-muted)] max-md:sr-only">{sg.label}</span>
            {seg(sg)}
            {i === 0 ? searchBox : null}
          </div>
        ))}
        <noscript>
          <button type="submit" className="btn secondary">
            Show
          </button>
        </noscript>
      </Card>
      {on.length ? (
        <ul data-active-filters aria-label="Filters on" className="mt-[var(--space-2)] flex flex-wrap items-center gap-[var(--space-2)] text-[length:var(--text-label)]">
          {on.map((a) => (
            <li key={a.name}>
              <Link
                href={href([a.name])}
                data-chip
                aria-label={`Remove filter ${a.label}`}
                className="inline-flex min-h-8 items-center gap-[var(--space-1)] rounded-[var(--radius-pill)] bg-[var(--action-soft)] px-[var(--space-2)] font-semibold text-[var(--action-soft-ink)] no-underline hover:bg-[var(--highlight)]"
              >
                {a.label}
                <span aria-hidden="true">×</span>
              </Link>
            </li>
          ))}
          <li>
            <Link href={href(on.map((a) => a.name))}>
              Clear
            </Link>
          </li>
        </ul>
      ) : null}
    </section>
  );
}
