# 0187 — Families is one table of every family: children, both years' fees, daycare, tickets and phones

Date: 2026-12-08
Goal: none — a screen, proved by `u145-families.spec.ts`.
Status: ACCEPTED (Nimish, 8 Dec 2026, on the live page: "the family page looks absolutely useless ... I thought it will be a much richer page where at a family level we can show how many children do they have, what's the total fees paid so far, whatever data points we can gather around family should be nicely there in the table"; "phone number, which is also hidden. Why do we need to hide it?"). Ticket #1254.
Amends ADR 0143 (who reaches the family record; the masked phone) and ADR 0179 items 6 and 7 for this page.

## Context
The live page opened with "10 children need the office ... 10 daycare only" and a "Mark dealt with" form per child,
then families 10 a page with the families holding an open exception first. Those 10 families have no child in the
record (their only child is daycare-only, and ADR 0143 item 6 makes no `child` without a grade), so page 1 showed
names and masked phones and blank Children and 2027-28 cells. Nothing about money, daycare or tickets was there.
The phone was masked by the page's own query, a planner's choice; the page is only for holders of the `families`
right (ADR 0174: office, owners, the 'everything' group), the people who ring parents.

## Decision
1. **One table, a row per family, every family on one page.** No pages; the search box narrows it; the head stays at
   the top while it scrolls. Sorted by the first parent's last name.
2. **The row**: Family (every parent with relation) · Phone (every parent's full number) · Children (each child's
   name, this year's grade and campus, next year's) · one column per fee year (the two newest `fee_plan`s): paid of
   billed with a `ShareBar` and the balance, from `fee_year_account` · Daycare this month (a booked `care_booking`,
   hours a day) and clubs (an open `club_place`) · open tickets (`pii.parent_request` not answered, by kind).
3. **A daycare-only child not in the record** (an open `daycare_only` exception of the family) shows in the family's
   Children cell, tagged "daycare only · not in the school record".
4. **One stat strip** (ADR 0153): families, children, siblings, each year's billed, paid and balance, daycare this
   month, open tickets. Quick filters: Balance due, Daycare or clubs, Open tickets, Child not in record.
5. **The exceptions leave the top.** Under the table, "Not in the school record": each open exception with its reason
   in plain words and what the office does about it; Mark dealt with (with the office's note) stays.
6. **Full phone numbers** for whoever may open the page (the `families` right). No mask.
7. A family opens over the list with its full record (`?open=family:<id>`), in the kit's Details dialog (ADR 0185).

8. **Look (Nimish, 8 Dec 2026, 17:20 UTC, on the first mock: "keep things as separate columns ... use the current colour
   scheme for classes ... be adventurous ... use the cornerstone brand colours ... for elements that are important")**:
   each child is its own line, with Child, Class now and Next year in separate columns (a grade is a `GradeChip`, its
   stage colour, then the campus); grouped column heads (Family, Children, each fee year, Services). Brand colours carry
   the important elements on this page: the stat strip's figures on brand fills (monsoon, olive, basalt, bamboo, haldi,
   clay), the 2026-27 head olive and the 2027-28 head bamboo, family names clay, daycare haldi, open tickets clay.
   This widens DESIGN.md's "brand: the logo only" for this page; the rule for other screens waits for Nimish.

## Consequences
- Names are still read through `pii.read_child` (logged) and `pii.parent`; no new table or function.
- A daycare-only child in the record (a `child` with no grade) is a schema change for a later ticket, with Nimish's OK
  for the live database; until then item 3 shows them.
- The full page `/setup/families/<id>` keeps the masked phone until its own ticket.
