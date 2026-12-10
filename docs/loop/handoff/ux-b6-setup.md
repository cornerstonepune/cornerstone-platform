# Handoff: UX batch B6, setup pages (ADR 0213)

Thread "Redesign setup pages". Converts /setup and /setup/* (not /setup/curriculum/studio, which the Curriculum Studio thread owns) and /skill-sets/[code]/edit to the kit.

## Done
- /setup: the cards are one grid (Area | What it holds | Now | Open <area>). Waiting items are fact pills. "Changed lately" is a grid. lib/setup-overview.ts drops the queries the page no longer shows (the page took 11 s on live).
- /setup/families: one fee column per year (paid, bar, due); daycare and tickets share a column; rows are folded by "Next year to fix" and then by the eldest child's class. Select-many offers "Fee reminders on WhatsApp", a click-list of /fees/<id>/whatsapp links that the office sends by hand (nothing is sent automatically), and "Print chosen".
- /setup/families/[id]: the parent actions are compact, so the table fits at 1440.
- /setup/staff, /setup/roles: grids folded by role or reach; switches are table rows.
- Curriculum, check (grouped by grade), sign-off (grouped by strand), skills, skill sets: typed sign/check/make actions. The skill set page uses Section instead of boxed Panels.
- Removed: Tile strip on How it works, the families brand CSS, the `thisYear` and `PERSON_TABS` dead exports.

## Left / known
- The P3 borders, 52 px rows and P7 breadcrumbs fail on every DataTable page until kit PRs 1419 and 1421 merge.
- How it works keeps its step cards because tests/workflows.spec.ts pins `article`.
- /setup/blocks is the old design-system gallery (8/12) and is unchanged. Proposed: retire it in favour of the DS-kit; tests u161 and u84 reference it.
- /setup/objectives, /activities, /skills/[code] and question-bank/[key] return 404 on the local copy (no class or bank data), so they are not measured.
- Done after #1439: the skill set's level Tip sits in the "At each level" heading. The sign-off Tip stays beside the sign line, where it explains the action.

## Families fix (Nimish, live, 10 Dec 11:59 UTC: "something is off here")
- Cause of the double child and "Daycare or clubs 0": the daycare-only children were since added to the record (family_child, no class), while their pii.family_exception lines still list them; the page drew both. Daycare counted only care_booking, which holds no booking for this month on live (care-carry not run), so daycare-only families counted 0.
- Now: a record child named in a daycare_only exception and with no class is that child (dayOnly), marked "Daycare only" in Class now, "—" next year, never "to fix"; an exception name the record lacks stays its own line ("not in the record"). Daycare or clubs counts daycare-only children; the column says "no daycare booked" when none is. The stat says "booked in daycare this month".
- Parents are their own column, one per line beside their phone; Family is the name alone. "to fix" is "set next year" and opens the family panel, where Correct sets it.

## Families fit (follow-up)
Fee cells no longer spill and nine columns fit 1440 with two fee years. Open: P6 (two list tables, page length) comes from
main's newer probe rule; "Not in the school record" is a second table pinned by u145's region, so folding it is a plan change.

## Live-rule pass (follow-up, PR 1458)
Done locally: Families 12/12, Roles one list, How it works words, Curriculum check shorter (see docs/ux/log/2026-12-10-b6-setup.md).
Next: Setup home (2 lists, cut off), Staff (words wrap), Catalogue (live: 4 lists, 7.7 screens; local data too small to show it),
How it works as one table (needs a plan-branch change to tests/workflows.spec.ts), Studio start with the curriculum redesign thread.
Re-measure on live only after the speed thread says live has recovered.

## Families redo (evening 10 Dec)
Closed group folds read as an empty table on live; replaced by class tags + first 15 rows + Show all. Never "pass" the
length cap by hiding rows behind closed bars again: the table must open with rows.
