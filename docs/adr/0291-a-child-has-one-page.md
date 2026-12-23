# ADR 0291: A child has one page

Status: accepted (Nimish, 23 Dec 2026: he chose "Pages first, test, then menu" on the console's new arrangement, whose second step is one page per
child. The arrangement and its score: docs/ux/nav)
Goal: none, proved by apps/web/tests/u87-class-picture.spec.ts, u72-children, u73-child-answers, u229-joining-form and u268-child-four-tabs
Screens: SO-child-four-tabs

## Context
A child had two pages. `/growth/[id]` (ADR 0268: Overview, Learning, Notes, Reports) opened from a name; `/children/[class]/[roll]` (page charter
B5: Skills, Notes, Papers, Report, and Care from ADR 0234) opened from the class picture, the peek, a note and the assistant. Each held things the
other did not. What a child must not eat and who to ring were only on the second, four presses away on the map of 23 Dec, and neither page led to
the child's parents.

## Decision
1. **`/growth/[id]` is the child's page.** Every link to a child opens it. `/children/[class]/[roll]` is only an address: it finds the child and
   sends the reader to the same thing on the child's page (`tab=notes`, `papers`, `report`, `care`). A child who is not the reader's, or none, leads to
   the class's own page, which says so.
2. **The four tabs stay.** Beside the actions, on every tab, five links to the rest of the child: Present %, **Care and emergency**, **Parents and
   fees** (for whoever may open the family), **The class**, Edit grade and class.
3. **Care is read, and the read logged, only when it is opened** (ADR 0234, unchanged), at `/growth/[id]?tab=care`.
4. **What moved.** The answers an educator signed off, newest first, are under Learning › Papers. "Against every skill" is on Overview. For a child
   whose skills are seen in class and not read from papers (nursery and KG), Overview opens with "Skills seen in class": the drawing, the table and
   the level sitting by sitting. The marks and lesson notes were already under Notes.
5. **The title is the child's full name**, with class and Sr. No. under it.

## Consequences
- The skill drawing is no longer shown for a child whose skills come from papers. The topic table on Overview says the same skills, with the answers
  behind them. The class picture's panel still lists them.
- Tests that opened the second page now say where it leads. What they check about the child is unchanged.

## Rejected
- Care as a fifth tab: a tab is a question about the child's learning; care is needed in a hurry from any of them.
- Taking the old address away: old links would break. It is a redirect and no page of its own; nothing in the console links to it any more.
