# ADR 0251: A layout sweep that measures what a person sees, on every page, every night

Status: accepted (Nimish, 17 Dec 2026 12:27 IST, project thread "Fix layout breaks and add visual checks", with a screenshot of
live /setup/families: "formatting issues and all; am surprised how you havent checked all these things despute such detailed
runs"; 12:29 IST "when i tell you to do detailed evaluations, testings etc. how do you not check the basic screens")
Goal: none — proved by the `layout` workflow's first green run on staging and a live re-measure (HANDOFF.md)
Screens: SO-families, SO-ux-kit

## Context
Every check so far read a page's words, links, buttons and a few box rules (ux probe, button sweep, every-screen audit, the
e2e suite). None measured where things are drawn, so Families passed them all while on live its table ran 326 px past its
card (parents' names cut at the left), "Resend the Onboarding Form" ran into the fee cell and daycare chips ran past the
table's edge. check_pr rule 7 keeps layout out of tests (a test pins behaviour, not pixels), so the check is a tool run
against a real site, like docs/ux/sweep.mjs.

## Decision
1. docs/ux/layout-check.js measures one page's geometry and reports six kinds of break: `page-wide` (the page scrolls
   sideways), `table-wide` (a table scrolls inside its card at laptop width), `spills` (out of its cell or its own box),
   `clipped` (text cut by a box too small, or a phone card's column label wider than its half), `overlap` (two lines of
   text or controls drawn on each other, after clipping by their scrolling boxes) and `wrapped` (a number, date or header
   on two lines). Closed `<details>`, hidden and screen-reader-only content and fixed/sticky bars are left out. An ellipsis
   is a choice, not a break. Plain browser JavaScript: it also runs pasted into a signed-in tab (how live is measured).
2. docs/ux/layout-sweep.mjs signs in, opens every page.tsx route (a [param] route at the first link to it) at 1440 and
   390 px, waits until the page stops changing, runs the check, and screenshots each broken page with the breaks
   outlined. Then See as parent on one family and the same for every /parent page. Exit 1 on any break.
3. .github/workflows/layout.yml runs it on staging (the made-up school, demo.founder) after every staging deploy, at 03:15
   IST and by hand. Never holds live (ADR 0250). Red keeps one issue labelled `layout-breaks` current, with the list; the
   screenshots are the run's artifact; the next green run closes it.
4. The breaks it found on its first run were fixed in the same change (HANDOFF.md lists them), so it starts green.
5. The made-up family on live (its children in the 'Demo' classes, phone 0000000001) is left out of the Families list
   unless a search names it; it stays in the database for the daycare walkthrough (demo-site note), to be removed later.

## Rejected
- Screenshot diffs (toHaveScreenshot): fail on every intended change and say nothing about what is wrong; rule 7.
- Only the ux probe: it scores principles per page, not geometry; it passed Families.
- Running the sweep on live from CI: CI has no live staff login (none should exist for a bot); live is measured from a
  signed-in tab instead, read-only.

## Consequences
- A layout break on any page now shows up within a day, with a picture, without anyone clicking through.
- Not covered: pages behind a parameter no other page links to (listed as notes in layout.json), dialogs and panels only
  open after a click, and data shapes staging's made-up school lacks (live is re-measured after visual changes).
