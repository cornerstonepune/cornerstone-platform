# Handoff: Curriculum as one place (ADR 0213 kit)

Thread "Redesign the curriculum experience". Nimish, 2026-12-10: "the curriculum page itself should have sub sections, and the builder should be a part of it."

## Done
- `app/(app)/setup/curriculum/layout.tsx`: one row of SectionTabs on every page under /setup/curriculum (Studio's start, run, lesson and prompt pages included): Map · Studio · To review · Sign-off · Skills and levels · All lists.
- SectionTabs (kit) learns query tabs: a tab or `also` with `?k=v` lights only on that path with those params and wins over the bare path. The old addresses (`?view=review`, `?approve=1`, `?view=appendix`, `/check`) keep working and light their tab, so no spec changes.
- Removed the loose link row (Appendix / To review / Every skill) from the map and the review view, and the separate "Studio" line from the menu (the Curriculum line already matches /setup/curriculum/studio).
- Sign-off's heading names the subject ("Maths"), not its code ("NUM").

## Left / known
- /setup/curriculum/skills and /sign-off showed "This page could not load" on live on 10 Dec ~12:00 UTC (DB time-out); the review view takes ~13 s. Speed is the page-speed thread's; this change adds no query.
- No counts on the tabs yet: the review counts cost ~8 s on live. Add them when the review reads are fast.
