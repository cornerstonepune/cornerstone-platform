# 0153 — One design system: the Uptimo look on the existing token names, for every screen at once (supersedes ADR 0150 §2)

Date: 2026-12-07
Goal: none — a look and a rule, proved by `m1-09-tokens.spec.ts` (the scale, the fonts, every text pair 4.5:1),
`apps/web/scripts/contrast.mjs --check`, `tokens.mjs --check`, the new `u160-one-design-system.spec.ts` (@core), and loop-guard rule 5 on every PR.
Status: accepted (Nimish, 7 Dec 2026, in the project thread: "whatever design language and themes … we are now finally aligning on,
can we create a design system out of it which I can then refer to at any place? And we are not again scouting for different things
… How do we achieve that consistency across the platform now?" Then, on the decision card "Switch every existing screen to Uptimo at
once, or only new ones?", he chose **All screens at once**.)

## Context

The platform already had one token pipeline: `docs/frontend/tokens.json` → `apps/web/design-system/tokens.css` (and the wireframe
`kit.css`), and loop-guard rule 5 already refuses raw colours and sizes in a PR. No page under `apps/web/app` types a hex. What it did
not have was one *answer*: `apps/web/design-system/PRINCIPLES.md` still described the lime-wash and terracotta brand-book look,
`docs/design-tokens.md` the D-073 palette, `docs/frontend/DESIGN.md` the "B rich" look, and on 7 Dec Nimish asked for the Uptimo look
(his argus repo: `docs/design/v2/LANGUAGE.md`, `UX-RULES.md`, `apps/web/src/ui/tokens.css`). Two threads that morning began adding
a parallel `u-*` token set for their own screens (ADR 0150 §2, PRs 1103 and 1107). Three descriptions plus a fourth namespace is how a
site ends up with every screen scouting its own look.

## Decision

1. **The token names stay; their values become Uptimo's.** Every page already names tokens, so changing `tokens.json` once moves all
   56 screens, the parent pages included. No `u-*` or `v2-*` namespace: ADR 0150 §2 ("fees only", "two looks side by side") is
   superseded. Mapping (light; dark from Uptimo's dark block):
   | Token | Uptimo | Value |
   |---|---|---|
   | `ground`, `panel` | page, panel | `#ffffff` |
   | `surface` | subtle | `#f7f8fa` |
   | `ink` / `ink-muted` / `ink-faint` (new) | ink / ink-2 / ink-3 | `#14171f` / `#4a5160` / `#646b78` |
   | `line` | line | `#eceef2` |
   | `line-control` | control-line | `#8a909c` (Uptimo's `#d5d9e0` is 1.4:1; a control's edge needs 3:1) |
   | `action` (+ `-ink`, `-hover`, `-soft`) | accent | `#25394a` slate |
   | `focus` | focus | `#2563eb` |
   | `link` | plan | `#1e40af` |
   | `scrim` (new) | scrim | `rgb(16 24 40 / 0.4)` |
   | `state-ok` / `-wait` / `-late` / `-quiet` (+ `-bg`) | gain / risk / loss / neutral | `#11673f` / `#b45309` / `#b91c1c` / `#4a5160` |
   | `menu*`, `bar*` | rail, header | white with a hairline; the active item is the accent |
   Kinds and subjects keep their colours (the school's own categories; Uptimo's `cat-1..5` play the same part). The brand materials
   (`brand-*`) stay, for the logo only.
2. **Type.** Inter for every word, Geist for every number (tabular figures), self-hosted, no serif. Four sizes only: 12 (labels, tags,
   column heads, captions), 13 (secondary), 14 (body, table cells, card titles), 20 (the page's h1, a drawer's title, a stat's figure in
   Geist 600). Uptimo's 24 px KPI size is dropped: Nimish found the summaries too big (7 Dec 2026, on the reference page). Weights 400 / 500 / 600; never 700. `--font-serif` remains as an alias of Inter until no file names it.
3. **Spacing, radius, shadow, motion** are Uptimo's: 16 px between cards and inside a card's edge, 12 px between things in a card
   (scale 4 / 6 / 12 / 16 / 20 / 24 / 32 / 48); radius 14 card, 10 control, 6 small, pill; one shadow scale of three steps (card, lift,
   pop); 160 ms / 220 ms on `cubic-bezier(0.22, 1, 0.36, 1)`, press to 0.97.
4. **Compact summaries (Nimish, 7 Dec 2026).** A page's summary is one slim strip (`StatTiles`): one card split into 2–4 cells, 64 px
   tall, each an icon in its state's tint, a label, the figure and a signed change; never a grid of big cards. The space goes to the
   table. Tables are sleek: 52 px rows, a glass sticky head, an avatar or icon on each row's thing, status as a dot pill, numbers right
   in Geist with the one that matters (the balance) in weight 600 and its state colour, row actions as icon buttons on hover.
5. **One kit, named.** Screens compose the parts in `apps/web/components` listed in DESIGN.md §0 (`PageHeader`, `StatTiles`,
   `StatusChip`, `DataTable`, `FilterBar`, `Button`, `Form`, `DetailPanel`, `Card`, `EmptyState`, `Notice`). A look a screen needs and
   the kit lacks is added to the kit, in its own ticket, never drawn in the page.
6. **One description.** `docs/frontend/DESIGN.md` is the only design document; its §0 is the rules. `PRINCIPLES.md` and
   `docs/design-tokens.md` are deleted. The reference page (DS-kit) shows every token and part and is published for Nimish.
6a. **A school system, never bland (Nimish, 7 Dec 2026, approving the reference page: "ensure that this is a school system - so
   enrich with tags, icons, colour coding - across different elements - obviously, it needs to have purpose, consistency - but we
   cant have a bland/boring system").** `tokens.json` gains `meanings`: one fixed look per category, the same on every screen. Colour
   families: state, kind, subject and the new **stage** (early years PG/N sienna, kindergarten K1/K2 cobalt, primary G1+ violet; a
   grade chip = stage tint + stage icon + code). Families with more members than distinguishable hues remain (service, ticket kind,
   difficulty) are an icon and a word. No colour value carries two meanings (u160 checks). Claude's reason for three stages rather
   than a colour per grade: fourteen grade hues beside 4 states, 7 kinds and 9 subjects cannot be told apart, and a colour that
   cannot be told apart is decoration, which Uptimo forbids.
7. **Enforced.** loop-guard rule 5 (no raw colour or size in a PR) stays. New `u160-one-design-system.spec.ts` (@core, every PR): no file under `apps/web/app` draws
   its own `<table>` element, or sets a colour, size, weight, radius or shadow inline, a typed length in a class or a raw colour (a page's own `<button>` and `<input>` are left to review and loop-guard rule 5 for now); the files that do today are listed
   in it and the list only shrinks. CLAUDE.md and the builder's brief say: use the kit, never scout another look.

## Consequences

- Layout tests retired (Nimish, decision card, 7 Dec 2026 14:12 UTC: "Retire them"): `u90-design-system.spec.ts`,
  `u968-band-is-a-card.spec.ts` and the font-size line in `u121-money-approve-pay.spec.ts`. They pinned the old look's sizes and gaps,
  which the screen-test rule (CLAUDE.md §4: never layout) forbids. The system is held by `u160-one-design-system.spec.ts`,
  `test_design_scale.py`, `contrast.mjs --check` and Nimish's approval of DS-kit by eye.
- Every screen changes look in one release. Some pages tuned to 16 px type and the dark basalt bar may need touch-ups; those are
  fixed in the kit (blocks.css, components) slice by slice, never with a page-local style.
- Existing tests that pinned the old scale and fonts (`m1-09-tokens`, `m1-09-calendar`) are changed in this plan to the new values,
  because the spec changed; nothing else in them is loosened.
- Threads drawing in `u-*` (PRs 1103, 1107, and S22 R7) move to these names; the mapping is in the table above.
- Uptimo's machine-specific parts (plant map, Pareto, machine chips) are not ported.
