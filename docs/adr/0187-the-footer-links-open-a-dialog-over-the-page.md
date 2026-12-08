# 0187 — The footer's two links open a dialog over the page; the map never waits on its numbers

Date: 2026-12-08
Goal: none — a fix, proved by `apps/web/tests/u70-report-a-problem.spec.ts` and `apps/web/tests/workflows.spec.ts`.
Status: ACCEPTED (Nimish, 8 Dec 2026, project thread: "how it works was not opening"; "Report a problem … takes a lot of time to
open up that page … you don't need to open up a new page itself … simple dialog … which can be easily closed using the close
button. Don't just keep on changing this wherever it's not required.")
Extends ADR 0153 (one design system: the dialog is a kit part).

## Context
Every signed-in page has two footer links. "How it works" (`/setup/how-it-works`) awaited one query of twenty counts before it
drew anything; on the live database it took past the page's 8-second wait (`lib/deadline.ts`), so the page always said "This page
could not load" (seen live 8 Dec, 17:05 UTC). "Report a problem" went to `/feedback`, a full page that also reads the person's
past reports and limits before it shows the form.

## Decision
1. **One kit dialog**, `components/dialog.tsx`: a native `<dialog>` opened with `showModal`; its heading names it; a × named
   "Close", Escape and a press on the dimmed page close it; it shuts itself before telling its owner, so it is gone at once; the
   heading stays in view while the body scrolls; `wide` = a large window, the whole screen on a phone. Every later dialog or modal
   (the Fees "Details" window, ADR 0185) uses it; no second one.
2. **The two footer links open that dialog over the page.** A plain press opens it; the link's address is kept, so a new tab or a
   page without script still opens the full page. Report: the same form (`ReportForm`), the page it was pressed on as "Where", and
   a link to the person's reports (`/feedback`). How it works: the same map as the page (`components/engine-map.tsx`).
3. **The map never waits on its numbers.** The map comes from `workflows.json` with no database; each step's live number streams in
   after it (20 s), and when the database is slow the step says "Not counted" instead of the page failing.
4. Nothing else changes: the pages stay, the words stay, the menu's "How it works" still opens the page.

## Not decided here
Why the counts are slow on the live database (likely the two skill counts that ask `skill_taught_in` of every class on the roll).
Unverified from the cloud; a later ticket if the numbers keep saying "Not counted".
