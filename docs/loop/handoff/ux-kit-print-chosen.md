# Handoff: kit PrintChosen (ADR 0213, P4), from batch B6

- Added `apps/web/components/print-chosen.tsx`: `PrintChosen`, a typed `print` action for a select-many bar. It marks `body[data-print-chosen]` and calls the browser's print.
- `apps/web/app/globals.css` (end): `@media print` rules under that mark hide the frame (nav, header, aside, footer, filters, facts, select bar) and every row of a select-many table that is not ticked.
- Nothing leaves the page: the paper is the ticked rows on screen. Use it as a secondary bulk action beside the real one (B6 Families uses it beside the fee-reminder click-list).
- Not verified: real paper output in each browser (checked in headless Chromium print emulation only).
