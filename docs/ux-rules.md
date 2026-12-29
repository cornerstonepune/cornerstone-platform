# UX rules for the educator's site

> **Superseded by ADR 0213 (10 Dec 2026):** the interface spec in `docs/ux/GOAL.md` is the page rules now. The tests below stay until each page batch replaces them with the measured rule.


Approved by Nimish, 2026-10-22. Held by tests (below); the pages that still break them are listed in `workflows.json`
under `ux.frozen`, and the list only shrinks.

## Desktop first, and the phone gate (UI-13, 9 Nov 2026)

Educators use the site on a desktop, so every screen is designed, tested and screenshotted at **1440 px** (not 1280, which
was the K2 screens' width until UI-13). A phone (400 px) must not break: every screen passes a smoke test there (it
renders, one h1, no console error, no sideways scroll of the page). The screens marked `phone_gate` in
`docs/frontend/screens.json` are held to more at 400 px: the same order, controls of at least 44 × 44 px with 8 px between,
the keyboard, and the words; a page's heading sits within the top 240 px (the 60 px bar and the
trail come first). KG observation (S9) is done on a phone and is such a screen.

**Four work states, not five chips.** Work is one of green (done), amber (to confirm, waiting on someone), red (do now,
late, a fix) or a quiet grey (to do), each an icon, a word and a colour (rule 10), taken from the STATES rows in
`apps/web/components/status-chip.tsx`. A child is a square cell and is never red: not seen is a dashed, untinted square. A
mark is an icon first (above ▲, below ▼, not willing a hand, absent a dashed ring). Nothing is ticked for her. The words
are in `apps/web/lib/voice-words.ts` and every icon in `apps/web/lib/icons.tsx`, the one icon file.

## The design language (CP-68, Nimish 17 Nov 2026)

One place holds the look: `docs/frontend/tokens.json` (generated into `apps/web/design-system/tokens.css`) and the shared blocks.

- **Colour.** A white page, ink text and one accent, the school's terracotta (`action`). The top bar is the brand's dark (the warm basalt of
  the old menu, `bar`), white words, and the page you are on as a terracotta pill; on a phone the tab bar is white and the active tab
  terracotta. A state keeps its green, amber or red (a cool crimson, so it is never read as the accent). A kind (period, child, activity,
  objective, skill, paper, note) keeps its own hue on its icon, tile and chip, always with its word, and every kind colour is at least 20
  (CIE76) from every subject and state colour (`docs/design-tokens-contrast.md`).
- **Subjects.** One fixed colour per look (`subject-<look>`: numeracy, language, language2, arts, music, movement, world, life), used as a
  dot, a chip or a lesson block's fill, always with the subject's word. Which subject wears which is the school's row
  (`config` `timetable.subject_looks`), never a constant in code.
- **Buttons.** Three: the main action filled in the accent (`.btn`, `.b-btn-main`, `Button`), one per view; a quiet outline (`.btn.secondary`,
  `.chip`, `.b-btn`); text (`.btn.tertiary`, `.b-btn-text`). No black fill anywhere.
- **Card.** One look (`.b-card`, and the older pages' `.panel`): white, the card radius, a hairline, the card padding; a card that is a
  link rises 1 px under the pointer. No card with an edge inside a card, and no coloured stripe down an edge.
- **Type.** Four sizes (12, 13, 14 and the 20 px figure; values in `docs/frontend/DESIGN.md` §1, ADR 0153); titles are tighter (negative tracking); counts in tabular figures.
- **Motion.** `motion-fast` for hover, `motion-base` for expand, collapse and a panel opening, one ease-out. Under
  `prefers-reduced-motion` nothing moves; colour still eases.
- **Held by** `apps/web/tests/u160-one-design-system.spec.ts` (static, @core), `node apps/web/scripts/contrast.mjs --check` (every pair AA) and
  `packages/engine/tests/test_design_scale.py`, which counts the one-off colours, corners, shadows, transition times, stripes and older
  classes still in each file (`docs/frontend/one-offs.json`): no file may grow or join, and the list only shrinks.

## The eight rules, and three more for the desktop

1. **One purpose, one main action.** The title says what the page is for; one main action; the page ends on a link to
   the next step. No dead ends.
2. **One table style.** The same columns, date and number formats, status chips and words everywhere.
3. **No long tables.** At most 10 rows shown (`TABLE_ROW_LIMIT`). More are grouped by week or class, or paged, with
   what needs the educator first.
   *Not a table:* a class's grid (the ClassGrid block: each child a square cell by Sr. No., today
   `app/(app)/voice/board.tsx`) shows the whole class at once and is never a `<table>`: eight columns at 1440 px, three on a
   phone. She marks children by tapping them, and a class paged ten at a time hides the child she needs (task M1-04, the
   agreed K2 design, 3 Nov 2026).
4. **No empty noise.** No column of zeros or dashes, no empty chip, no line under the title over 140 characters
   (`PURPOSE_MAX`).
5. **One count, one meaning.** Computed once, the same on every page and in the menu. Only What needs doing (once Today) has a count.
6. **The school's words.** Educator, regroup, Easy/Medium/Hard/Advance. No taxonomy, rung or kind on an educator's screen.
7. **Phone and desktop.** Desktop first at 1440 px (above). On a phone the menu is a drawer behind the bar's Menu button (a
   modal: Escape closes it, each line 44 px or taller), the bar keeps the mark, the search and
   the person, and a table scrolls sideways in its own box or becomes a list; it must not break there. A screen marked
   `phone_gate` also passes the phone gate list above.
8. **Setup out of the way.** Statistics, question counts, old scans and reader statistics sit behind a "details" link.
9. **A list is a table, and a table has its filter row.** Rows and aligned columns: subject, class, grade, status and the
   like are columns, never tags floating in a line. Text is left, numbers right, a status centred, each column the same
   width on every page of its kind; the head stays at the top and a row lights under the pointer. Six rows or more have a
   `FilterBar` above them, in the same place on every page: dropdowns (class, subject, grade, status, week, as fit), a
   compact search, the filters that are on shown beside them with a × each, and one click to clear them all.
10. **A status is an icon, a word and a colour.** Never colour alone. One chip (`StatusChip`), one map of the school's
   states to green (done, right), amber (waiting on someone or something) and red (needs the educator now), and a quiet
   grey for a state with nothing to do. Red is rare. A state is added to `STATES` before a page uses it.
11. **The bar and the sidebar are for getting around** (page charter A1, Nimish 12 Nov 2026, replacing the four doors of #690). One bar
   across the page, 60 px high and in view while it scrolls (ADR 0306): the school's logo (BrandMark, 40 px high, a link to Today), the search, the person and acting as
   (the coordinator's), help and sign out, and nothing else. The menu is a **left sidebar** under the bar, always there from 701 px, folding
   to its icons (kept for the next page) and a drawer on a phone, grouped by the educator's jobs: My day, Timetable, Children, Assessments,
   and School for the coordinator (a view, never a permission: `lib/access.ts` still says what anyone may open). A page's line is marked
   `aria-current="page"`; the section lit is the one the walk started from. The right side of a page is its **detail panel** (A2), never
   a list of links: a page not yet moved to it keeps its rail until its own screen's pull request.
   Nothing caps the width: the bar, the main column and the footer use the whole width beside the sidebar with the token gutters (24 px);
   only a running paragraph (the purpose line) keeps a readable line length (62 ch), never a table, grid, list or the page itself (U81). The
   one count in the site is on Today. The search is a typeahead of at most five suggestions with no results page; what is typed travels in a
   POST body, never in an address or a log. Everything in the bar and the sidebar is a tap tall: 44 px under a thumb, 36 px with a mouse (ADR 0306). Nothing in a shared block, the bar
   or the sidebar names a subject. Above a page's title is its trail: the section, then the thing, and the browser's Back for the rest. A
   control whose target screen is not built is not drawn (`lib/built.ts`).
12. **A person sees their own.** What a person sees is what their staff row names: its classes and subjects, every class when
   none is named. Each page carries its own filters (`FilterBar`) for what only it needs, starting at that scope. A view,
   never a permission (`lib/viewing.ts`, `lib/access.ts`). **Acting as** replaces the old "Viewing" control: a coordinator
   can look at the site as an educator sees it (the switch in the bar); it changes what is shown, never what is allowed.
13. **No approve-all.** An approval is a row's own action on its own item. No page offers one button over every row
   (`apps/web/tests/u62-scope-and-todo-logic.spec.ts`; the pages that still do are `ux.approveAll` in `workflows.json`).

## The educator's week, and its pages

| Day | Step | Page (menu item = page title) |
|---|---|---|
| Wednesday | see what waits | Today |
| Wednesday | say what was taught | What needs doing (a topic is marked taught in its own row) |
| Thursday, Friday | approve | Assessments (an assessment's pack, approved on its own screen) |
| Friday | print, give, follow | Assessments |
| Monday | papers come back | Upload papers |
| Monday | settle what the reader was not sure of | Assessments (the child's paper: each answer, then sign it off) |
| Monday | read the class | Children (the class picture, and a child) |
| Setup, apart | | Curriculum; Question bank |

The menu is the sidebar (`apps/web/lib/menu.ts`, page charter A1), and the table above is how the week runs through it:

| Section | Its pages, in this order | Who |
|---|---|---|
| My day | Today (`/today`, which carries the one count) · Notes to confirm · What needs doing (until it joins the coordinator's Today, B1b) | everyone; What needs doing the coordinator's |
| Timetable | Week · Fortnight · Materials (Time by subject, B3, once the engine reads it) | everyone |
| Children | Class picture · Parent reports | everyone |
| Assessments | Assessments · Upload papers (until it joins an assessment, B6) · Question bank | everyone |
| School | Across classes · Curriculum · Skills to approve · Staff · Classes · Timetable rules · How it works | the coordinator |

Help, the Guide, Report a problem and the password sit outside the menu: the "?" and the person in the bar, and a link at the foot.
The page and its section are marked, no word of the menu names a subject. Held by `apps/web/tests/u53-the-menu.spec.ts`, `u13-frame.spec.ts`
(2, 2b, 6) and `u75-setup-nav.spec.ts`.

## The blocks (`apps/web/components/`)

| Block | Use it for |
|---|---|
| `Screen` (`components/app-frame.tsx`, inside AppFrame) | Every page. Props: `stage`, `title`, `purpose` (one line, 140 characters at most), `action` (the one main action), `next` (the next-step link), `details` (optional link to setup and numbers), `rail` (optional: what the page is connected to, and Capture here). `action` and `next` are required, so a page cannot leave them out. |
| `DataTable` | Every table. Props: `columns` (with a `value` for each cell, which is what empty-column hiding reads), `rows` (needs-you first), `rowKey`, and `more`: either `{ by, href? }` to group, or `{ page, href }` to page. `more` is required, so a table that can pass 10 rows always has a way to the rest. A column says how it aligns (`num` right, `status` centred, else left) and may fix its `width`. `extras` adds a row's data attributes and a full-width row under it (an assessment opened to its copies). On a phone it is a list of labelled cards. |
| `StatusChip` | A state in a row or a heading: icon, word, green, amber or red. The states, words and tones are in `STATES`; add one there first. |
| `FilterBar` | The filter row over a table: `filters` (a dropdown each: name, label, value, "all" words, options), `search`, `keep` (what the page holds while filtering). One row (charter A4): the first `FILTERS_IN_ROW` (3) dropdowns, the rest behind "More filters", which says how many are on. A GET form: the filters are in the address. |
| `Cards` | Compact cards: a title, one line, at most two chips (one `status`, one whole `count`: charter A3), one link. |
| `DetailPanel` | The right side of a page (charter A2). `open`: the thing chosen (its `key` `<kind>:<id>`, as the address's `?open=` says it; its tabs, the same for the same kind; its actions; its full page) or none, and then `summary`: three or four `StatTile`s. Closes on × and Escape, focus back on the thing. First page on it: the Timetable's week (`components/lesson-panel.tsx`). |
| `StatTile` | A big whole number and one line (charter A3); a row of them is `StatTiles`. Never a sentence with a number in it. |
| `SubjectTag` | A subject's icon, word and colour on any block, the colour from the school's subject rows (`lib/subject-looks.ts`); `SubjectMix` splits a count by subject. |
| `EmptyState` | Nothing to show: one line and, where there is one, the one useful action (`next` for a link, `action` for a form with its button: beside the line, never inside its paragraph), quiet. On a `Screen` page the shell supplies the next step. |
| `CountChip`, `Meter` (`components/count-chip.tsx`) | "n to do" as a quiet chip (`tone` "act" when it needs her, "done" when nothing is left), and how far along as a small bar with its figures. Whole numbers, tabular figures. |
| `SubjectDot` | A subject as a dot of its colour beside its word, where an icon is too much. |
| `Count` | A number of things waiting. Give it the same `of` and value wherever it appears; the bar's badge carries the same `data-count`. |

Rules and constants: `apps/web/lib/ux-rules.ts`; the menu: `apps/web/lib/menu.ts`. The frame (bar, sidebar, trail) is `AppFrame`; the one state scale (green secure, amber practising, red needs help, grey not seen; rubric levels 0–3 on it) is `lib/state-scale.ts`. The first page on the blocks is `/capture/check`; copy it.

## How the build holds the rules

- `packages/engine/tests/test_ux_rules.py` (in `bin/check`, no database): a page not on the list must be built on
  `Screen`, have no hand-built `<table>`, and no `sub=`/`purpose=` over 140 characters; a page on the list must
  still break exactly what it lists.
- The same test holds rules 9 to 11: a page with a hand-drawn `chip` is a tag list (`taglist`), a table with no `FilterBar`
  has `filter`, a `<Pill>` or `<MarkPill>` drawn by hand is a status with no icon (`status`); `StatusChip` cannot draw a
  state without its icon; the bar's sizes are read from `lib/ux-rules.ts` (`BAR_HEIGHT_PX`, `TOP_BAR_MIN_PX`,
  `SEARCH_PX`). A rule written down for the first time lists the pages that break it once (`ux.rules`); after that it
  ratchets like the others.
- `engine ratchet` (CI): nothing joins `ux.frozen`, no rule comes back to a page that kept it.
- `apps/web/tests/u51-ux-rules.spec.ts` (browser): each page as it renders: a table over 10 rows, a column of zeros or
  dashes, a count that differs from the menu's, no main action or next step, a line over 140 characters, a table of six rows with
  no filter row, a status with no icon; and the bar's sizes. A page not on the list must keep all of them.

## Taking a page off the list

1. Build the page on `Screen`, and its tables on `DataTable`.
2. Delete its entry from `ux.frozen` in `workflows.json` (the test fails until you do, and fails if you do not).
3. Run `bin/check` and `cd apps/web && npx playwright test tests/u51-ux-rules.spec.ts`.
4. Note it in the branch's `docs/notes/<goal>.md`.

Not yet held by a test: rules 6 and 8 are reviewed by eye.
