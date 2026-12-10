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

## Pass 2 (10 Dec, after the live review of every tab)
- To review and All lists keep the h1 "Curriculum" (specs pin it) but say their own purpose; To review drops the map's totals from its summary band.
- All lists is one table under the filter row: the subject chips and topic list beside it are gone (Subject and Topic are filters), `components/curriculum/navigator.tsx` deleted; the Origin column dropped (Filled already says sheet/machine/person; Origin stays a filter), so the table no longer runs off the right at 1440.
- Skills and levels says what waits once: the amber waiting line with a typed sign link; the duplicate green button is gone.
- Studio and Sign-off lose the extra "Curriculum" eyebrow line (the tabs and breadcrumb say it).

## Pass 3: each tab names itself (plan/curriculum-tab-headings)
- h1: Map "Curriculum", To review "To review", All lists "All lists", Skills "Skills and levels" (Studio and Sign-off already had their own).
- Four spec lines that pinned "Curriculum" on those views now pin the new words (u74:125, u104:164, m1-13:107, screens.spec skills row). Nimish's card, 10 Dec.
- Tab counts stay off: To review's counts take seconds on live; add them when those reads are fast.

## Pass 4: counts on the tabs
- layout.tsx streams the tabs' numbers after the page (Suspense; fallback = the same tabs with no numbers): To review = offers + open questions + lessons + skills waiting (as page.tsx counts them), Studio = curricula waiting on you. `lib/curriculum-tab-counts.ts`, each read with a 3 s deadline; slow or refused = no number.

## Pass 5 (10 Dec night): 12/12 on live (UX thread's 21:00 UTC re-measure)
- Check this week: grade tags with counts over the one table (a list over 20 rows opens on its first grade; `?grade=all` shows every row), Confirm/Objectives cells on one line, Tip on "objective", no eyebrow.
- Sign-off: its tables are `wide` (Cambridge sentences on one line, rows under 44 px).
- Skills and levels: kit Column `line` (a phone card cell takes the whole line); Skill and Levels use it (card was 351 px, 4.8 screens).
- Question bank: plain-number answers right-aligned on one line, table `wide`, item key moved to the row link's title.
- Unverified until live: the scores themselves (re-measured after deploy).

## Pass 6 (10 Dec 22:10 UTC): after PR 1529 went live
- Live probe at 22:00 UTC: check 12/12 at both widths, sign-off 12/12 at both, skills 12 at 1440 but 4.4 screens at 390, question bank 1440 P3 (Answer cells not right-aligned, rows 54 px from the two-line Topic and skill cell) and 4.5 screens at 390.
- Fix: the Answer column is `num`, Topic and skill is on one line (26rem, `line` on phone), the skills Topic column is `line`, and the Say button follows the skill sentence on a phone card.

## Pass 7 (10 Dec 22:50 UTC): after PR 1532 went live
- Live probe: on the bank at 1440 the answers are right-aligned now, but rows are still 54 px because long word problems wrap. The bank is 4.6 screens at 390 and skills is 4.3 at 390.
- Fix: kit Column `phone: false` (left off phone cards, CSS `td.desk`). Skills Levels uses it, since it is the same on almost every row. Bank: Level moves before Topic and skill, Kind is `line`, Topic and skill is 18rem and Answer 7rem, so a question gets about 700 px.
- Open: a long text question can't fit on one line at 1440. An ellipsis fails P13 and a wrap fails P3, so the UX owner was asked whether question rows count as exempt.
- 22:50 UTC: the UX owner said no truncation and no new exemption. The bank question cell is now the kit two-line cell (question, then topic and skill), and the Topic and skill column is gone.
- 23:30 UTC: on live, the bank scores 12 at 1440 and at 390 (3.8 screens). Skills at 390 was 5 screens: `td.desk` lost on specificity to the compact-card value rule (display flex). Fixed with a selector one step more specific.
- Also added kit Column `bare` (no label line on a phone card) for the Skill sentence. Tested on live by injecting the CSS: skills at 390 went to 3.6 screens with no fails.
- 23:55 UTC: on live the bank was 2.6 screens at 1440 (cap 2.5). Its foot is now two columns at xl (levels, what the bank is, statistics | changed lately), and Statistics moved into the foot with fixed widths (36rem). Removing the Changed lately band on live saved 263 px (1789 -> 1526 at a 700 px viewport).
