# Goal: every page passes the interface spec

Read this first in any thread that touches a screen. Update the log at the bottom before you finish.

## The goal (yes/no)

**Every console and parent page passes all 12 measured principles at laptop (1440 px) and phone (390 px) width, on the sweep, with Nimish's look-and-feel sign-off on the samples.**

- Measured by: `docs/ux/probe.js` run on every route in `docs/ux/scoreboard.json` (the sweep). Result per page = principles passed out of 12.
- Target: 100% of pages at 12/12, both widths. No page merges if its score drops (ratchet).
- Baseline (10 Dec 2026, live, 1440 px, probe v1): /my-day 8, /attendance 10, /timetable 8, /children 6, /children/assessments 6, /setup/curriculum 7, /fees 5, /setup/families 6, /worksheets/taxonomy 6, /fees/receipts 8; /library and /setup/question-bank showed "This page could not load". Only near-empty pages scored 12 (see "known probe limits"). The probe v2 baseline goes in `scoreboard.json` (`node docs/ux/sweep.mjs`).
- Done means: the sweep is green on live for every page in the list, not "the PR merged".

## The 14 principles (source: the spec doc, approved by Nimish 10 Dec)

| # | Principle | Measured rule (what the probe fails) |
|---|---|---|
| P1 | Explains itself | exactly one h1; a purpose line of 20 words or fewer; at most one primary button |
| P2 | Typed actions | every school-verb button (upload, check, sign, send, print, make, pay, take…) sits in `[data-action=<kind>]`: one icon + colour per kind, everywhere |
| P3 | Real grids | lists of like things are tables, not card piles; every cell visibly bordered on 4 sides; numbers right-aligned; rows ≤ 44 px; sticky header past 12 rows; no tinted empty cells; no columns cut off sideways. On a phone (DataTable `table.list` as cards) the card rules apply instead: no card cut off sideways, every link/button in a card ≥ 44 px tall (ticks ≥ 24 px), values on the card's columns (≤ 2 left edges) |
| P4 | Act on many | any table of 6+ rows whose first column is a child, family, paper or staff member has row checkboxes and a select bar |
| P5 | Boxes sized to content | no framed box with < 12% ink, < 70% of its height used, or < 45% of its width used (wide boxes); no full-width strip of equal number cells |
| P6 | Rich with structure | no stretch over 1.5 screens without a heading or tab (a phone card list or a table with a sticky header labels itself and does not count); ≤ 40 links per screen |
| P7 | Wayfinding | breadcrumb on every page; the menu's current item names the page |
| P8 | Short paths | (not on the probe) the 5 jobs in ≤ 3 clicks: walked by `u13-route-walk` |
| P9 | Speed | server answer ≤ 1 s; title on screen ≤ 2.5 s; a loading sign within 0.1 s of a press |
| P10 | Tips | a page using school terms (secure, sign off, objective, claim…) has ⓘ tips |
| P11 | Colour means something | ≤ 12 fill colours besides the 8 action kinds; no tinted whole rows |
| P12 | One name, one number | no "1 papers", no banned words (borrow, teacher on parent pages, NaN, payment gateway), no digits glued to ₹ |
| P13 | WCAG 2.2 AA | targets ≥ 24 px (inline links and table cells excepted); no sideways scroll; axe wcag2a/aa/22aa clean (sweep spec) |
| P14 | Safe | (not on the probe) bulk sends and money edits confirm first; parent notes never bulk-signed |

Thresholds are ours, set 10 Dec; change them only in this file, with the reason in the log.

## Known probe limits (be honest about these)

- An empty page passes most rules (nothing to fail). Each batch checks its pages with realistic rows (local copy + fixtures), not only live.
- P8 and P14 are behaviour, checked by specs, not the probe.
- `table[data-calendar]` is exempt from "numbers right-aligned" (dates in a month grid are labels, not quantities).

## The kit (what pages are built from)

Grid table, typed action button (8 kinds), facts row, select bar, ⓘ tip, breadcrumb + back/forward, side panel, tabs, segmented toggle, loading bar. Look: `/mnt/project-files/ux-audit/samples/` (kit.css + 4 sample pages, each 12/12 on the probe). Code: `apps/web/components/` once the kit PR lands. A missing look is added to the kit first, never drawn in a page.

## Batches

| Batch | Pages | State |
|---|---|---|
| B0 Kit | tokens (type), DataTable grid + select, ActionLink/ActionButton, Tip, SelectBar, facts pills, back/forward, probe + sweep | merged (PR 1417) |
| B1 Teaching day | /my-day, /period/[id], /timetable (+build, rules, delayed, materials), /make (+section, week, custom), /notes | not started |
| B2 Assessments | /children/assessments (+[key], [roll], report, upload), /across, /library, /worksheets/taxonomy, /educator/materials/review | not started |
| B3 Children | /children, /children/[class], /children/[class]/[roll], /growth/[id] (+map, parent, report), /attendance, /children/register, /children/reports | not started |
| B4 Parent console | /parent (+progress, timetable, messages, notices, pay, receipts, send, care), /login/parent | converted (PR, 10 Dec): 12/12 except /parent 11 (P7, greeting h1 pinned by u190) |
| B5 Money | /fees (+[family], bank, care, receipts, upload), /money (+approve, new, pay, rules), /stock (+buy, count) | not started |
| B6 Setup | /setup and every /setup/* page, /skill-sets/[code]/edit | PR 1427 (no page down; 4 of 16 at 12/12, rest wait on kit rows/borders/trail) |
| B7 Office | /children/parents, /notices, /staff/leave, /feedback, /guide | not started |
| B6 Setup | /setup and every /setup/* page, /skill-sets/[code]/edit | not started |
| B7 Office | /children/parents, /notices, /staff/leave, /feedback, /guide | converted (PR after 1420); left: kit fixes owned by B2 (trail) and B3 (grid frame, row height, rail labels) |

Each batch: convert its pages to the kit, delete the code it replaces (dead exports, unused components, broken links), run the sweep, and never merge a page whose score went down.

## Log (newest first; one line per batch run)

- 10 Dec 2026: B6 setup (PR 1427): /setup 9/8→10/11, families 6/6→11/11, roles 10/11→11/11, curriculum 9/9→12/12, sign-off 8/8→11/11, skills 7/6→11/12, skill set 5/6→10/11; classes, question bank, edit, catalogue 12/12; families gets a WhatsApp fee-reminder click-list for ticked rows (sent by hand) and Print chosen.
- 10 Dec 2026: probe v2.2: P5 strips count only cells side by side (same top), not stacked phone cards or lists (B3).
- 10 Dec 2026, B7 office: local copy + made-up rows (8 tickets, 7 notices, 6 leave requests, 6 reports). Before → after (on main with kit 1419 + probe v2.1): 1440 /children/parents 11 → 11 (open ticket 10 → 11), /notices 10 → 11, /staff/leave 8 → 11, /feedback 9 → 11, /guide 8 → 11; 390 /children/parents 10 → 12, /notices 11 → 12, /staff/leave 9 → 12, /feedback 9 → 12, /guide 7 → 11. No page dropped. Left at 1440: P3 only (outer cell frame, B3; rows over 44 px where a row holds a 44 px `Button`, a compact row button is a kit gap). /guide 390: one phone-card target under 44 px. Kit: `Section` (PR 1420), Tip 24 px target, Tip pop not drawn until shown. 57 dead web symbols and 3 dead files deleted.
- 10 Dec 2026: probe v2.1: phone card lists checked by card rules (was: failed as grid rows at 390, found by B3); card title link 44 px tall; P7 reads the lit menu link's accessible name (the visible one on a phone); P12 matches NaN by case and as a word ("consonant", B6); the Screen details link is 44 px tall; P4 counts only lists whose first column is the child, family, paper or staff member (B5).
- 10 Dec 2026: B4 parent console on the kit. Probe on made-up rows (local copy), before -> after, 390 and 1440 alike: /parent 8 -> 11, progress/timetable/messages/notices/receipts/care 11 -> 12, pay 10 -> 12, send 9 -> 12, /login/parent 10 -> 11. Pages with real rows (receipts, timetable, signed notes) not probed: the copy has none.
- 10 Dec 2026: kit PR (B0) opened: type 15/13 px minimum, white grids, facts pills, typed actions, select-many, tips, back/forward.
- 10 Dec 2026: spec approved; probe v2 (visual borders, oversized boxes by used space, cut-off tables, inline-link exemption); 4 samples 12/12 at 1440 (+ parent at 390); live baseline running.
