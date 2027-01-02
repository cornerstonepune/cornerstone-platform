# A family's page is one page (2 Jan 2027)
- Nimish, 2 Jan: "all of that should be there in like one simple place, one page"; card: "Build all, families first". ADR 0334.
- `/setup/families/[id]`: Open now (`open-now.tsx`), Fees with a year switch (`fees/family-fees.tsx`), What happened (`happened.tsx`), Parents, Children. No tabs. Old `?tab=` addresses still open it.
- Daycare, clubs, a parent's payment to check, cheques, tickets and reversals answer on the page (`from`, `fees/answers.ts`).
- New kit parts: `press-window.tsx`, `switch-view.tsx`, `fresh-on-return.tsx`. A table in a window opened from a table keeps its frame (`blocks.css`).
- Everyday jobs added: family-invoice, family-fee, family-daycare; family-msgs is two presses now.
- Checked locally: u334, u145, u146, u172, u229, u248, u285, u290, u297, u308, u336, u167, u185, u187, u231; the jobs walk as founder and coordinator.
- Next: an invoice for an amount not yet due, or something new with a name (needs a migration); then the Families list points here and the Fees window, full account and Remind go.
- No migration, no stored row changed.
