# The page check's fixes (thread "Fix issues the page check finds")

- 29 Dec 2026, Nimish on a family's fees: the Fee column was far too wide while the child's name broke over four lines. One thread now walks every page against 72 checks, this one fixes what it finds, a release at a time.
- **A table's column is as wide as what it holds** (`apps/web/lib/column-width.ts`, used by `components/data-table.tsx`): read from the cells' own words. A page's `width` is now the least a column takes; leave it out unless the cell draws no words (a picture, a form). Only a column of sentences takes the room that is left. `like` lines up two tables that stand one under the other.
- A family's fees say whose they are and what for once over the table where every line is the same, and in columns only where the lines differ.
- Words on tags and tiles start with a capital (CSS, so the words themselves and what a test reads are unchanged). A date in a table reads "01-Jun-2026", its hyphens no longer pushed apart. A row's buttons have a heading, Actions.
- `docs/ux/polish-check.js`: what looks careless though nothing is broken. Run it in a page's console: `__polishCheck(window)`.
- Next: one date format, one class name everywhere, page tops at one height, then the single pages.
