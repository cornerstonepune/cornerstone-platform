# ADR 0253: The layout sweep also runs on live, read-only, once a night

Status: proposed 17 Dec 2026 (coordinator, after the live re-measure in project thread "Fix layout breaks and add visual
checks"); waits for Nimish's yes and the live sign-in he creates. Amends ADR 0251 ("Rejected: running the sweep on live from CI").
Goal: none — proved by the `layout live` workflow's first run on live (HANDOFF.md)
Screens: SO-ux-kit

## Context
ADR 0251 swept staging only and measured live by hand from a signed-in tab. On 17 Dec the hand re-measure of 116 live pages
found 9 breaks on 6 pages that staging passed: they need real rows (long assessment rows, the documents list, the full
maths grid, level approvals) that the made-up school lacks. A by-hand pass after each visual change will be forgotten.

## Decision
1. `.github/workflows/layout-live.yml` runs `docs/ux/layout-sweep.mjs --live` against https://console.cornerstoneschool.in at
   22:00 IST nightly and by hand.
2. `--live`: GET only after the sign-in (no See-as-parent press, so no parent pages), one page at a time 1.5 s apart, one page
   per route pattern: about 200 page reads a night, after school hours (the 11 Dec 1,250-page walk drained the disk IO budget).
3. It signs in as its own staff login, secrets LIVE_LAYOUT_EMAIL + LIVE_LAYOUT_PASSWORD; without them it does nothing. The
   login is created by Nimish on live (never by a thread), with the least role that opens the pages to be measured.
4. Red keeps one issue "Layout breaks on live" (label layout-breaks) with page addresses and break kinds only, no page text.
   Screenshots (they show real names) are the run's artifact for 3 days. Never holds a release.

## Rejected
- Seeding staging from an anonymised copy of live: covers the data shapes without a live login, but anonymising every
  pii field correctly is a project of its own and a leak if wrong. Worth doing later; not a reason to wait.
- Measuring live from Nimish's Chrome after each change: depends on someone remembering; it was missed before 17 Dec.

## Consequences
- A password that can open live pages lives in GitHub secrets. Mitigation: its own login (revocable alone), least role,
  read-only by the sweep's own code, artifacts kept 3 days.
- Parent pages on live stay unmeasured by CI (See as parent is a write); staging covers their layout.
