# Cornerstone School OS: the design system

**The one design document of the platform** (ADR 0153). Every screen, every wireframe, every builder follows it; nobody scouts
another look. The look is Uptimo's (Nimish's argus repo, `docs/design/v2/`), carried on this platform's own token names. Values live
in `tokens.json` and nowhere else; this file says what they mean and how to use them. The reference page is `design/wireframes/DS-kit.html`
(published for Nimish: see `HANDOFF.md`). Retired and deleted: `PRINCIPLES.md` (brand-book look), `docs/design-tokens.md` (D-073),
"B rich" (`docs/decisions/2026-11-09-the-look-rich.md`, history only).

## 0. The rules (read these first)

**The interface spec (ADR 0213, Nimish 10 Dec 2026) is the measure of every page:** 14 principles, 12 of them measured on every route by
`docs/ux/probe.js` (`node docs/ux/sweep.mjs`), the goal and thresholds in `docs/ux/GOAL.md`. In short: a page explains itself (one h1,
a short purpose line, one primary action); the school's eight jobs are typed buttons (`ActionLink` / `ActionButton`: take, upload,
check, sign, send, print, make, pay); lists are real grids; bulk lists have select-many; boxes are sized to their content; long pages have
sections or tabs; a breadcrumb with back and forward; ⓘ tips (`Tip`) on school words; colour means one thing; plural and number words are
right; WCAG 2.2 AA; the page is white. **The look is ADR 0306 (Nimish, 29 Dec 2026): Uptimo's own**, finer than ADR 0213's: 12/13/14/20 px in Inter
alone, hairlines, desk-sized controls, one colour for the main action, glass only on what floats, and no number that moves.

1. **Tokens by name, never by value.** `var(--state-late)`, never a hex, `rgb()`, a pixel size or a Tailwind colour. loop-guard
   rule 5 refuses it in a PR; `u160-one-design-system.spec.ts` refuses it in `apps/web/app` (a page's own `<table>`, inline colour or size, typed length, raw colour).
2. **Compose the kit; never draw a part in a page.** A page uses the parts below. A look the kit lacks is added to the kit in its
   own ticket (with its test), then used. No page writes its own `<table>`, `<button>`, `<input>`, colour, font size or weight.
3. **Answer first, facts as pills, space to the content (Nimish, 7 Dec 2026; ADR 0213).** A page opens with its title (20 px), one
   purpose line (20 words at most) and its figures as small cards sized to their content: the label over the number (in its state colour
   when it needs someone), drawn by `StatTiles`; one figure alone is a fact in the line. Never a full-width strip of equal cells, never a grid of big cards.
3a. **Icons carry the scan.** Every stat, every primary and secondary button, every row's thing (an initials avatar for a person or
   family, the kind icon for anything else) and every row action has an icon from `lib/icons.tsx`. A row action is a small button with its word (and icon), always
   visible: "Details", "Remind" (ADR 0185; an icon alone read as odd).
4. **One primary action per page** (`Button` default = `action` slate). Everything else is a quiet button or a row's action.
5. **A status is a tag**: icon + word + tint (`StatusChip`), never colour alone. Green done/paid, amber waiting/due soon, red
   overdue/do now (work and money only; a child is never red), grey nothing to do. Red is rare.
6. **A table is one white card with hairlines** (`DataTable`, ADR 0306): a faint line between rows and between columns, a pale head in 12 px,
   body-size text (14 px), rows about 40 px, the head sticky, no edge or shadow round a cell; a name that opens something is ink over a faint
   underline, blue under the pointer; text left, numbers right with tabular figures under a right-aligned head; colour only on a cell that carries a state or the number that matters, never a whole row. A list a person acts on
   in bulk has a tick per row and a bar of typed actions (`select`). Long lists scroll (no paging; filters and search stay at the top). A
   row opens its detail in the right panel or a large window (`DetailPanel`, in the URL); every column shows, a wide table scrolls inside its card.
7. **Numbers**: Indian grouping (₹ 1,83,44,500; lakh and crore compact in a stat, exact in the table); dates DD-Mon-YYYY;
   changes signed. Code computes every figure; the page prints it.
8. **Detail on demand**: summary → right panel → full page, three levels at most. Empty, loading and error states are designed.
9. **Words**: the school's words (educator, never teacher, where a parent reads it; exchange / regroup; Easy / Medium / Hard /
   Advance). Never an id, an enum or raw JSON on screen.
11. **A school system, never bland (Nimish, 7 Dec 2026).** Every category a person scans has one fixed look on every screen,
   from `tokens.json` → `meanings`: a **status** is a state pill; a **grade** is a chip in its stage's colour with the stage icon and
   the grade's code (early years sienna, kindergarten cobalt, primary violet); a **subject**, a **kind** of thing, each its colour and
   icon; a **service** (school, daycare, club), a **ticket kind** (absence, concern, grievance) and a **difficulty** (Easy to Advance,
   1–4 pips) are an icon and a word on a neutral chip. A colour means one thing: no two meanings share a value (u160). A child's
   avatar wears its stage tint; an adult's is neutral. A new category is added to `meanings` first, then drawn.
12. **Colour leads the row; tables are as wide as they read (Nimish, 8 Dec 2026, ADR 0179).** A row is never tinted whole
   (ADR 0185): colour sits on the cells that carry it, the state chip, the row's number that matters (`lead`, red or amber with
   the row's state, `DataTable` reads it from the state column or `tone`) and any cell a column tones (conditional formatting).
   A share paid or collected is banded: under 50% red, 50–75% amber, 75% and above green. A table is as wide as its columns
   (`wide` only for words that need the page); in a narrow box or on a phone a row is a compact card. A thing opened from a list
   opens beside it or in a large window (`DetailPanel`, in the URL) so it is read and corrected without leaving the list; money
   changes only through its forms, behind a review and confirm, never by clicking a figure.
13. **Read by its cues first (Nimish, 22 Dec 2026, ADR 0279).** Four signals, one job each: the tile's colour is the part of school
   life, its drawing the exact thing; red, amber and green are urgency only, on a chip with its word; the button's colour is what a
   press does. A page passes a name to `CueTile` / `CueRow` and never picks a colour. A sentence that explains the screen is cut:
   say it with a chip, a face, a day or a bar. A form that adds something opens from one button.
10. **When Nimish corrects a look, it becomes a rule here or a check**, so it is never corrected twice.

| Need | Part (`apps/web/components`) |
|---|---|
| The page's eyebrow, h1, verdict line and its one action | `PageHeader` (`parts.tsx`) |
| A compact summary of 2–4 figures | `StatTiles` / `StatTile` (`stat-tile.tsx`) |
| A status | `StatusChip` (`status-chip.tsx`); add a state to its `STATES` table before a page uses it |
| Rows: sticky head, paging, grouping, sort | `DataTable` (`data-table.tsx`) + `FilterBar` (`filter-bar.tsx`) |
| A button | `Button` (`ui/button.tsx`): default is the one primary; `outline` / `ghost` for the rest |
| A form and its fields | `Form` (`form.tsx`) |
| A thing opened on the right, in the URL | `DetailPanel` (`detail-panel.tsx`) |
| A part of a page: heading, count, one line of why, a link at the right; its content on white, no box (ADR 0213) | `Section` (`section.tsx`) |
| A titled box (a form that groups, something that floats) | `Card` (`cards.tsx`) |
| Nothing to show, a refusal, a notice | `EmptyState`, `NotYours`, `Notice` |
| A job, a parent's subject, any thing in a list: its tile, name and line of chips | `CueRow`, `CueTile`, `Fact` (`cue.tsx`); list it with `DataTable tableClass="b-cuelist"` |
| A person, a day, how far work has got | `Who` / `Face`, `DayTile`, `WorkMark` / `WorkBar` (`cue.tsx`) |
| The top of one thing's page; what was learnt | `Band`; `Notes` / `Note` (`cue.tsx`) |
| Tabs | `ui/tabs.tsx` |
| An icon | `Icon` (`lib/icons.tsx`), one set, one stroke |
| How much of a whole is paid or done (paid green, the rest in its state) | `ShareBar`, `PaidSplit` (`share-bar.tsx`) |
| A school week's booked days | `WeekStrip` (`week-strip.tsx`) |
| A service, a parent's request kind | `ServiceChip`, `TicketChip` (`service-chip.tsx`) |
| The name of a child, family, class, member of staff, assessment, receipt or ticket: a link to its one home, plain text when the viewer may not open it (ADR 0186) | `EntityLink` (`entity-link.tsx`; homes in `lib/entities.ts`) |

## 1. Tokens

Every colour, size, radius, shadow and motion is a token in `docs/frontend/tokens.json`. `apps/web/scripts/tokens.mjs` writes
`apps/web/design-system/tokens.css` (light, and dark under the system setting); `wireframes/kit.mjs` writes `wireframes/kit.css`
from the same file. `contrast.mjs` holds every text pair to 4.5:1 and every edge to 3:1 in both themes.

| Family | Tokens | Meaning |
|---|---|---|
| Neutrals | `ground` `surface` `panel` `ink` `ink-muted` `ink-faint` `line` `line-inner` `line-button` `line-control` `link` `focus` `highlight` `scrim` | white page and card, the quiet `#f7f8fa` strip (table head, hover), text in three steps, hairlines (a card's, inside a table, a button's), the 3:1 edge of a box a person types in, links (underlined), the focus ring, a selected row, behind a drawer |
| Accent | `action` `action-ink` `action-hover` `action-soft` `action-soft-ink` | Uptimo slate `#25394a`: the one primary button, a chosen chip or tab |
| Frame | `menu*` `bar*` | the rail: a quiet `#f7f8fa`, the page you are on raised in white; the header: glass with a hairline |
| States | `state-ok` `state-wait` `state-late` `state-quiet`, each with `-bg` (`state-wait-fill` for a bar) | green / amber / red / grey, always with icon and word |
| Kinds | `kind-*` (+ `-bg`) | which kind of thing a tile or card header is |
| Subjects | `subject-*` (+ `-bg`) | a lesson's edge, icon and word |
| Brand | `brand-*` | the logo only; never a state, never the accent |

**Type** (`--text-<name>`, `--lh-<name>`, `--weight-<name>`, `--font-<name>`): Inter for words (`--font-sans`) and for
numbers (`--font-num`, class `.num`, tabular figures). Four sizes: `title-page` 20 (the one h1, a drawer's title),
`figure` 20 (a stat's value), `body` / `lead` / `title-section` / `title-small` 14, `secondary` 13, `label` / `eyebrow` /
`caption` 12. Weights 400 text, 500 numbers, 600 titles and labels; never 700.

**Spacing** `--space-0`…`--space-7` = 4 / 6 / 12 / 16 / 20 / 24 / 32 / 48; `--space-card` 16, `--space-card-tight` 12; `--tap` 44
(a control under a thumb); with a mouse on a screen 768 px or wider `--tap` is `--control` 36 and a row's button `--control-small` 30. 16 between cards and inside a card's edge, 12 between things in a card.
**Radii** `--radius-card` 14, `--radius-control` 10, `--radius-small` 6, `--radius-pill`. **Shadow** `--shadow-card` (the faintest
ground shadow; the card draws its own hairline), `--shadow-lift` (a clickable card under the pointer, a popover), `--shadow-pop` (a drawer, a sheet).
**Glass** `--glass` + `--glass-blur`: only what floats (the header, a menu, a chart's tooltip, a toast; the page behind an open window is dimmed by `--scrim` and blurred); never a
card that holds data (Uptimo rule 3). **Charts** `--series-1`…`--series-8` in order (no state hue; a state is said by a tag),
`--chart-axis`, `--chart-grid`; one idea per chart, direct labels, a tooltip with the exact value, a source line; small charts are the kit's
own SVG (`Spark`, `Trend`, `StackBar`, `HeatGrid`); a big trend chart library comes with the first screen that needs one, through the kit.
**Motion** 160 ms fast, 220 ms base, one ease-out `cubic-bezier(0.22, 1, 0.36, 1)`; a press scales to 0.97; nothing fades in on
load; under reduced motion nothing moves.

## 2. The frame (AppFrame)

Since the page charter (`page-charter.md` A1–A2, approved 12 Nov 2026) the menu is a sidebar and the right side is a detail panel.

```
┌ bar ──────────────────────────────────────────────────────────────────────────┐
│ [logo]                                   [search]  person · Acting as  ?  Sign out │
├──────────────┬────────────────────────────────────────────────────────────────┤
│ [fold]       │ My day › Today, the school                 (trail: section › thing) │
│ MY DAY       │ EYEBROW · FACTS                        ┌ DetailPanel ─────────────┐ │
│  Today (7)   │ Title (h1)                             │ [tile] the thing     [×] │ │
│  Notes …     │ Purpose line, ≤140 characters          │ Move · Edit · full page  │ │
│ TIMETABLE    │ blocks… (a grid, a list, a board)      │ Activity|Children|…      │ │
│  Week …      │   choosing a thing opens it on the     │ (nothing chosen: 3–4     │ │
│ CHILDREN …   │   right: ?open=<kind>:<id>&tab=…       │  stat tiles, no links)   │ │
│ ASSESSMENTS …│                                        └──────────────────────────┘ │
│ SCHOOL …     │                                                                │
└──────────────┴────────────────────────────────────────────────────────────────┘
phone (≤700 px wide): Menu button, mark, search, person; the sidebar is a drawer (a modal); an open panel is a sheet over the page
```

- **Bar**: the BrandMark links to Today; search; the person and acting-as (coordinator); help; sign out. Its items, with the sidebar's
  lines and the Menu button, are `screens.json` `bar`, in that order.
- **Sidebar**: the sections of `apps/web/lib/menu.ts` (My day, Timetable, Children, Assessments, School for the coordinator), each a
  heading with its icon in a tile of the section's colour (My day clay, Timetable numeracy blue, Children child teal, Assessments
  objective violet, School olive) on the `menu` ground; the page you are on `aria-current="page"`, filled with its section's tint; the
  section of the walk lit. It folds to one
  icon per section (a cookie keeps the fold); on a phone it is a drawer. Only Today carries a count.
- **Trail**: the section, then the thing (two levels) plus the browser's Back.
- **DetailPanel** (right): what a page's thing is, in tabs; the same tabs for the same kind (a lesson: Activity · Children · Materials ·
  History). Escape or × closes it and focus returns to the thing. With nothing chosen: no panel; the page's stat pills are a band under the title and its other facts sit at its foot (13 Nov 2026). A page not yet moved to the
  charter keeps its old **rail** (ChildPeek, "Connected to", Capture here) until its own screen's pull request.
- **Phone**: the switch is a container query on `.frame` in the kit, a 700 px media query on the site.

## 3. The state rule

A state is **an icon, a word and a colour, never one alone** (`.chip`, `.sq`, `.att`, `.step` with `data-state=`).

| `data-state` | Colour | Words (examples) |
|---|---|---|
| `late` | red | do now, late, clash, for you to judge |
| `wait` | amber | to confirm, this week, moved, practising, wrong |
| `ok` | green | done, secure, right, results in |
| `quiet` | grey | to do, emerging, blank, absent |
| `unseen` | grey on panel, dashed edge | not seen yet |

**Red is for work, never for a child.** A child below, not willing, not seen or at level 0 is grey or amber. If two
things on a screen are red, one is wrong. A chip on a tinted cell gets `.on-tint` (panel fill, 1 px ring), because the
amber and Arts tints, and the red and Language tints, sit close. **Settled (Nimish, 12 Nov 2026):** a rubric's levels are grey (0), amber (every level between) and green (the top), never red; red stays for work (a clash, an overdue check), never on a child.

## 4. Kinds, subjects, icons

| Kind (`data-kind`) | Colour | Icon concept |
|---|---|---|
| `period` (and fortnight, timetable) | slate | `period` |
| `child` | teal | `child` (ChildPeek's top edge) |
| `activity` | indigo | `activity` |
| `objective` | violet | `objective` |
| `skill` | orchid | `skill` |
| `assessment` (and a child's paper) | sky | `assessment` |
| `note` (and materials) | stone | `note` |

Subjects (`data-subject`): `numeracy` blue (icon `numeracy`), `language` brown (`language`), `arts` gold (`arts`, its icon
and word in `subject-arts-ink`), `fixed` sand (settling, fruit, lunch, going home). A subject is always icon + word +
colour, like a state.

**Icons**: Lucide only, stroke 1.9, 16 / 20 / 24 px (`.ic.s`, `.ic`, `.ic.l`). A wireframe writes
`<i class="ic" data-icon="<concept>">`; the site writes `<Icon name="<concept>">` from `apps/web/lib/icons.tsx`. The
concept names are that file's `ICONS` keys plus `ADDED_ICONS` in `wireframes/kit.mjs` (period, assessment, photo,
setup, timetable, children, not-seen, numeracy, language, arts, materials, details, upload, help, sign-out, acting-as,
open, trail, moved, clash, board, table, group, cluster, history, close). A builder who first needs one of those moves it into `ICONS` and deletes it from
`ADDED_ICONS` in the same commit. No screen names a Lucide icon directly.

## 5. One main action, one purpose

Each page: one eyebrow (kind icon + two or three facts), one h1 equal to the screen's `title`, one purpose line of at most
140 characters, **exactly one main action** (`.btn-main`, filled with `action`; on a screen whose main action is a tap,
such as the class grid, there is no filled button), one next step. Nothing is ticked for an educator: no button over
every row; an approval is the row's own action.

## 6. Names

The repository is public. **No real child's or staff member's name is ever in git**: not in a wireframe, a fixture, a
test or a screenshot. Every name drawn comes from `wireframes/fake-names.json` (alliterative animals for children,
spice surnames for staff); `check.mjs` fails on any other. A child's name is shown only on screens whose `elements` list
a `child_name`, read from `pii.child` by `child_id` at render time; it never goes into a URL, a log or a state word.
UI-1 generates `apps/web/tests/fake-names.ts` from the same JSON, so the site has one list.

## 7. A page is full, and what moves is a board

Three rules from revision 1, for every screen drawn from now on:

1. **No empty-looking region.** At 1440 and at 400, a screen with a blank stretch (a narrow form beside nothing, a rail
   under its boxes, a short table) gets a **second block** that uses data the target tables really hold: a last-seen strip,
   counts by state, the recent notes, a week strip. Each datum carries its `data-source`; a figure no table can give is a
   gap, not an invention. A second block adds no control that is not on the screen's `elements`.
2. **Anything that moves through stages is also a board.** Offer it as a KanbanBoard next to its table, joined by the
   Table | Board toggle (`.seg`, two `role="tab"` links, the address carries the tab): the assessments (the seven steps
   grouped into four lanes by who has the paper), the educator's what-waits-on-me, the notes (to confirm, confirmed).
   Batch 3's reports, curriculum drafts and fortnight steps follow the same rule. A wireframe draws both views, each under
   a small heading, the chosen view first.
3. **Wherever children are listed they can be grouped.** By state on a skill, by skill and level, by class, with a count per
   group (§10). Groups are computed from rows that exist; nothing is stored. Saved educator groups are not drawn:
   they are a backend decision (`DATA-GAPS.md`).

## 8. How to make a wireframe

The order of work (Nimish, 9 Nov 2026): UI-14 builds the tokens, UI-13 the frame and UI-2 the 26 blocks in the app,
porting `blocks.html` and `components.css` into components. Until then, a wireframe is drawn in this kit, as below.
Afterwards, a wireframe is a page assembled from those real components, with fixture rows shaped exactly like the
target tables. It follows the same rules: the same `data-el`, `data-bar`, `data-source` and `data-gap` tags, the
same names, and the same two widths.

1. Read the screen's entry in `screens.json`: route, who, blocks, `elements`, rail, capture, main, empty, phone, data,
   `done_when`.
2. Copy `wireframes/picture.html` to `wireframes/<screen-id>.html`. Keep the two frames: `<section class="wf"
   data-viewport="1440">` and `data-viewport="400"`, with **the same markup in both** (the phone layout comes from
   kit.css).
3. Set the lit door, trail, eyebrow, h1 (= `title`), purpose. Draw as the role that sees most (a coordinator for `both`).
4. Build the main column and rail **only from blocks in `blocks.html`**: copy a block's markup, change the content. No
   new class, no `<style>`, no `<script>`; `style=""` may only set a `--custom-property` (a bar's length, a grid's
   columns, a board's lanes). A block that is missing is added to `components.css` and `blocks.html` first, in its own
   commit. Where a child is listed, the ChildPeek is drawn open at the top of the rail for one child on the page.
5. Mark every control: `data-el="<i>"`, `i` = its 0-based index in that screen's `elements`. A control repeated (each
   square, each skill link) carries the same index. A `child_name` element is text, not a control. Bar items carry
   `data-bar="<i>"` (index in `screens.json` `bar`); trail links carry `data-trail`. Nothing else may be clickable.
6. Bind every shown datum: `data-source="<table>.<column>"` (several separated by spaces; `pii.<table>.<column>` for
   pii), using **the target tables** in `specs/CP-27/target-tables.md` and the columns in `supabase/migrations`. A
   computed figure names what it counts (`enrolment.child_id` for "24 children").
7. Anything the target tables cannot give gets `data-gap="<what is missing>"`: kit.css draws it with a dashed amber
   outline and the words. Add a row to `wireframes/DATA-GAPS.md`.
8. Sample data from `fake-names.json`, the school's words (educator, exchange / regroup, Easy / Medium / Hard /
   Advance, secure / practising / emerging / not seen), and the empty state from `screens.json` `empty`.
9. Run `node docs/frontend/wireframes/check.mjs <screen-id>.html` until it says PASS; open the file in a browser, both
   themes (`data-theme="dark"` on `<html>`). Nimish approves the picture; only then is it built.

## 9. How to turn an approved wireframe into a page

1. The route is the screen's `route`; a server component by default.
2. Each `data-block` region becomes the component of that name in `apps/web/components/`; port its markup and class
   names from `blocks.html` once, then reuse. kit.css's block rules become that component's styles, still naming
   only tokens.
3. Each `data-source` becomes a field of the page's one query; each `data-gap` is a backend question that must be
   closed (DATA-GAPS.md) before the slice starts, never a hard-coded value.
4. Each `data-el` becomes the control the inventory test (`tests/u70-inventory.spec.ts`) drives by that index; each
   `data-bar` is AppFrame's. Keep the same element types (a link stays an `<a>`, a filter a `<select>`).
5. The page passes the screen's `done_when`, the generic checks of SPEC §7, a screenshot per theme, and looks like the
   approved wireframe at 1440 and 400. A difference from the wireframe is a change to the wireframe first, approved
   again, never a quiet change in code.

## 10. Boards, groups, clusters, the child's peek (revision 1)

- **KanbanBoard** (`blocks.html`): one lane per stage, each lane headed by its state's icon, word and a count; each card is a
  link (kind tile, one line, one fact, a state chip). Lanes are `--lanes` columns that scroll sideways in their own box on a
  phone, as a table does. An empty lane says so in words. Cards are the same rows as the table beside it: a lane's count
  equals the table's rows in that state, and nothing is ticked for an educator.
- **Groups**: a `Group by` select (a `filter` element) and, under it, a heading with the state's icon, word and a count over
  each group, then the same squares, rows or chips. A child is in exactly one group; the counts sum to the rows.
- **Clusters** (the skill and class pictures): children who share a place on a topic (for example secure here and ready for
  the next skill), as a card with its count and the children as chips. **Code decides, not a model**: they are computed from
  `child_skill_state` and `evidence_event` (a backend gap row, `DATA-GAPS.md`), and a child may be in several.
- **ChildPeek**: tapping a child anywhere a child is listed (a row, a square, a chip, a name on a claim line) opens one
  child's recent history in a panel: state counts, then notes, observations, papers, state changes and corrections newest
  first, each with who and when, then **Open the child**, the only way from a list to the child's own page. The top of the
  rail on a wide screen, a sheet over the bottom on a phone; Escape closes it and focus returns. The address carries the
  Sr. No., never a name. On a confirm screen a square still changes the mark; the peek opens from the name.
- **Week strip** (`.days`): seven cells for the last seven school days that had a confirmed lesson; a noted absence is a grey
  `absent` cell with its word, a day with no lesson is blank, never "present". The school has no register: it reads
  "absences noted" (issue 551).

## 11. Files

| File | What it is |
|---|---|
| `wireframes/kit.mjs` | writes `kit.css` from `tokens.json`, the icon map and `components.css` |
| `wireframes/components.css` | the blocks' rules, tokens only (the source; edit this, then run kit.mjs) |
| `wireframes/kit.css` | generated; the one stylesheet every wireframe links |
| `wireframes/schema.mjs` | replays `supabase/migrations` to know every table's columns today |
| `wireframes/blocks.html` | the 28 blocks, drawn once each, and the group, cluster and week-strip patterns |
| `wireframes/<screen-id>.html` | one wireframe per screen (the pilot: `picture.html`) |
| `wireframes/check.mjs` | holds every wireframe to the rules above (and the kit's gaps, paddings and margins to the spacing tokens); `--gaps` holds DATA-GAPS.md to screens.json |
| `wireframes/provisional.json` | columns the backend decided in issue 551 and has not built; a `data-source` may name one |
| `wireframes/fake-names.json` | the only names allowed |
| `wireframes/DATA-GAPS.md` | what the screens needed that the target tables did not have, how the backend decided each (0 new tables), and what is still open |
