# Money in, money out and what is left (ADR 0322, thread "Make console navigation intuitive and measurable")

- 29 Dec 2026, slice 5 and last of the arrangement Nimish approved the same day (`design/wireframes/SO-console-rearranged.html`). On top of slice 4 (PR 1871).
- Tabs: `lib/menu.ts`, Money's `pages`, each with `within` (its second row) drawn by `components/line-tabs.tsx` and `section-tabs.tsx`.
- Time: `app/(app)/setup/finance/period.ts` (`periodOf`, quarters from April), `period-bar.tsx`, used by profit and loss, Money out, salaries, bills, fee register.
- Over time: `profit/over-time.ts` adds up `linesByMonth` (the engine's own lines, ADR 0306/0307); it computes no new money rule. `profit/timed.tsx` draws it, `profit/head.tsx` is the page of one head, `out/page.tsx` is Money out.
- The practice school now has two staff claims waiting (`deploy/staging/seed_demo.py` `claims`), so that approving one can be walked. The staging site gets them at its next reseed.
- Navigation map: `span` and `head` in an address name a place (`docs/ux/nav/lib.mjs`, `score.py`); three new everyday jobs: spent-quarter, spent-head, balance-sheet.
- Not known on live yet: salaries, bills and claims have no rows there, so most of Money out and the profit say "Not known yet" until the office enters or uploads them.
- Page check's findings that went in with this: a class opens under the name on its card ("Grade 1") with a way back, columns with nothing in them are not shown, the "Needs help" tag marks only the children the skills bar shows in red (125, 126); Fees no longer carries a red "Overdue" beside its title and says whom the other year's sum covers (121, 122); the notes on Tally start at the heading's edge (38). Rows on Fees are still tall when a family owes for two years (22): open.
