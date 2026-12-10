# 0213 — One interface spec: 14 principles, measured on every page

Date: 2026-12-10
Goal: none — a rule, measured by `node docs/ux/sweep.mjs` against `docs/ux/GOAL.md` (every page 12/12 at 1440 and 390 px), not by a test.
Status: ACCEPTED. Nimish, 10 Dec 2026: the spec (Claude Doc "Console interface spec and test plan") approved 12:38 IST; the four
sample pages (`design/wireframes/SO-ux-kit.html`) approved 12:52 IST with "bigger fonts, as much white background as possible,
alignments … this should become the whole design system for everything going ahead; remove everything else".
Supersedes: `docs/ux-rules.md` (22 Oct) and `docs/frontend/page-charter.md` (draft, 12 Nov) as the page rules. Amends `docs/frontend/DESIGN.md`
§0 rules 3 (summary strip), 6 (sleek unboxed tables, 52 px rows) and 11 (colour) where they conflict; ADR 0153 (one design system) stands.

## Context
- Nimish, 10 Dec: pages are cluttered (too many links, empty space, oversized cards, endless scroll, no sections), flows unclear
  (Assessments grade → topic → paper; My day tiles open pages with nothing to do), no select-many anywhere, small type.
- The repo already had rules (ux-rules.md, the page charter, DESIGN.md §0) held by tests that check words and parts, not what a page
  looks like. Pages passed every test and still broke the rules a person sees. A probe of live pages on 10 Dec failed every page
  of substance (see `docs/ux/GOAL.md`, baseline).

## Decision
1. **The 14 principles** (explains itself, typed actions, real grids, act on many, boxes sized to content, rich with structure,
   wayfinding, short paths, speed, tips, colour means something, one name one number, WCAG 2.2 AA, safe) are the page rules. Each has a
   measured rule in `docs/ux/GOAL.md`; 12 are measured by `docs/ux/probe.js` on a rendered page, P8 and P14 by behaviour specs.
   Sources: GOV.UK Design System, Carbon, Polaris, Primer, NN/g (data tables; 10 heuristics), WCAG 2.2, Vercel Web Interface Guidelines.
2. **Type is larger** (the menu folds and details open in a right panel, so a page has its full width): body and table text 15 px,
   secondary 14, labels and captions 13 (nothing smaller), section titles 17, the page title 26. `tokens.json`.
3. **White first.** Pages, tables, summaries and empty states sit on white with a faint line; grey or a tint only on a cell or chip
   that holds something.
4. **Tables are real grids** (`DataTable`, globals.css `table.grid`): every cell drawn on four sides, the head a firmer line, body-size
   text, a row about 40 px, numbers right-aligned in tabular figures; colour only on cells that carry a state or the number that matters.
5. **Typed actions** (`components/ui/action.tsx`): the school's eight jobs (take, upload, check, sign, send, print, make, pay) each have one
   drawing and one colour on every page. The page's one main action is `primary`. A button that is none of the eight is a `Button`.
6. **Facts, not tiles** (`StatTiles` restyled): each figure is a pill sized to its content (number + label), never a full-width strip of
   equal cells.
7. **Select-many** (`DataTable select`, `components/select-bar.tsx`): a table of children, families or papers that a person acts on
   in bulk has a tick per row and a bar of typed actions for the ticked rows. Never for signing parent notes (Nimish, 9 Dec: each note
   is opened and signed on its own).
8. **Tips** (`components/tip.tsx`): a school word (secure, sign off, objective, claim…) carries an ⓘ that explains it in place.
9. **Back and forward** beside the breadcrumb (`components/trail.tsx`).
10. **One system, nothing beside it.** A look the kit lacks is added to the kit first. Each page batch (`docs/ux/GOAL.md`) converts its
    pages and deletes what they no longer use (components, CSS, dead exports, broken links).
11. **Measured, ratcheted.** `node docs/ux/sweep.mjs` probes every route and writes `docs/ux/scoreboard.json`. A page's score never goes
    down in a PR. The probe measures layout on purpose; it is a sweep tool, not a test under `tests/` (check_pr rule 7 stands for tests).
12. **No pagination** stays (Nimish, 7 Dec): long lists scroll with a sticky head and filters. `TABLE_ROW_LIMIT` paging is retired page by
    page in the batches (ux-rules.md rule 3 is superseded).

## Consequences
- Every page changes look at once where it uses the kit (tables, facts, type size). Pages that draw their own parts change only when
  their batch converts them; until then they score low on the sweep, which is the point.
- `docs/ux-rules.md` and `docs/frontend/page-charter.md` say at the top that this ADR supersedes them; their tests stay until a batch
  replaces each with the measured rule.
- Thresholds (20-word purpose line, 40 links a screen, 44 px rows, the oversized-box limits) are ours, set 10 Dec; they change only in
  `docs/ux/GOAL.md` with the reason in its log.

## Amendment, 10 Dec 2026 (Nimish, on the live site)
- One list per view. Summaries ("children to watch", "by weekday", side boxes) become filter tags with counts; picking a tag filters ONE full-width table that holds every relevant column for that entity. No second list stacked wherever there is room. Probe P6 fails more than one list table (5+ rows) on a view.
- Numbers, dates and headings never wrap; a group or summary row keeps its values in the table's columns; a table never wraps its words while leaving room beside it. Probe P3 fails each; the kit sets headings and number/date cells nowrap.
- Page length: at most 2.5 screens on a laptop (1440) and 4 on a phone (390), measured with the first group opened, no exemption for lists (a long list is filtered by its tags, not scrolled). Text cut off at a box edge fails P13.
- Tables are embossed cells (Nimish chose drawing B, then "okay better" on its colour version): the table is a pale tray (`--surface`), each cell a white tile with its hairline, `--radius-control` and the new `--shadow-tile`, 4 px apart. Headings bold, in full ink; short columns (chips, states, actions) centre their heading, names stay left, numbers right. A grade is always its GradeChip (stage colours) in a table. On a phone the row is one raised card.
