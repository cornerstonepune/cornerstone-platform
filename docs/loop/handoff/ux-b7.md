# UX B7 — office and help pages (handoff)

- Pages done (PR 1428, merged 10 Dec): /children/parents, /notices, /staff/leave, /feedback, /guide. Kit `Section` (PR 1420). Scores: 390 all 12/12 (guide 11), 1440 11/12 (P3 is kit-level).
- Locked tests that pin these pages: u163 (parents Show box is a `<select name="show">`), u12 (one `details[id]` per screen on /guide), u70 (feedback state text "taken up").

## Guide names (plan/guide-names, PR 1429): WAITS for Nimish's OK on changing a locked test
- /guide listed pages by their h1 pattern ("{the built name}", "the skill's name"). screens.json gets an optional `guide: { title, purpose? }` on the 7 pattern-named screens; help.mjs uses it; help.json regenerated (`node scripts/tokens.mjs`). u12 now expects the guide name and refuses braces or a lowercase "the " in a summary. Do not merge before Nimish answers the test card.

## Guide fits the length cap (10 Dec, after the live sweep: 4.2 screens > 2.5)
- The "I want to" table repeated every page that "Each page" already lists. It is gone: each page row now carries its own Open link (`a[data-job]`, only for built screens), and the menu groups sit in columns. Local probe v2.3: /guide 12/12 at 1440 and 390, about 1.9 screens at 1440.

## Trail wraps a long page name (10 Dec, live sweep 23:20 IST)
- /feedback scored 11 at 390 because the trail truncated "Report a problem or suggest something". components/trail.tsx now lets the current-page name wrap to two lines. Local probe: /feedback 390 12/12. PR 1510.
