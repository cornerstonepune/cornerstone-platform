# 0179 — Colour leads the row, tables are as wide as they read, paid is green, and things open beside the list

Date: 2026-12-08
Goal: none — a look and a rule, proved by `u147-fee-desk.spec.ts` (each row's tone), `u145-families.spec.ts` (a family opens beside the list) and `u160-one-design-system.spec.ts` (tokens only).
Status: ACCEPTED (Nimish, 8 Dec 2026: "the screens are too bland, have some tags/colours/icons ... dont make these as long stretching tables"; on the shots, "proper colour coding for remainder fees, fees paid shown as green ... edit stuff in the same place without moving screens"; card "Roll out version 2 to every screen?": "Yes, roll it out", 09:42 UTC)
Extends ADR 0153 (one design system) and DESIGN.md §0 rule 11; adds rule 12.

## Context
The Uptimo look (ADR 0153) is on every screen, but a table of 7 columns ran across 1,400 px with grey text, a status
was the only colour in a row, and on a phone each row was a 300 px stack of "label ... value" lines. Families listed
every exception as a red warning (daycare-only is not an error) with a 44 px button per row. Daycare's bookings, two
rows, spread across the page. A family's page was a separate page: the office left the list to correct a child.

## Decision
1. **A row leads with its state.** `DataTable` tints the row with its state's tint (red, amber, green; grey is no tint),
   never a stripe down its edge (docs/ux-rules.md); a chip on a tinted row sits on the panel colour. A page may pass `tone(row)`; otherwise the row takes the tone of its first state column's `StatusChip`,
   so every table with a state column gets it at once. A column marked `lead` (a balance) is weight 600 and takes the
   row's red or amber.
2. **A table is as wide as it reads.** A table's card is capped at its columns' widths (a free column 18 rem); `wide`
   lets a table of words take the page.
3. **A row is a card where the room is narrow**: under 768 px and in any box under 36 rem (a side panel), the first
   cell is the title, the state sits top right, the other cells two to a line, label over value.
4. **Money in colour**: paid is green; what remains is red when overdue, amber when due soon (`ShareBar`, `PaidSplit`).
   A fee row's Paid cell has the bar; the fee panel opens with Paid and Remaining (and how much is overdue).
5. **Kinds by icon**: a daycare week is a `WeekStrip`; a parent's request kind is a `TicketChip` with the icons
   tokens.json already named (`ticket-concern`, `ticket-grievance`), now drawn in `lib/icons.tsx`.
6. **Long lists are cut**: Families' "to fix first" is grouped by reason, 5 a group with "Show all"; all families page at 10.
7. **Things open beside the list**: a family opens in the Families page's side panel (`?open=family:<id>`), with next
   year's programme corrected in place; the full page stays at `/setup/families/<id>` (the same body, `family-view.tsx`).
8. **No click-to-edit on money**: amounts change only through the panel's forms (record payment, correct a charge).
   A parent's phone is not edited inline either: it is the parent's WhatsApp sign-in; a phone change is a later ticket
   with a confirm and a log.

## Consequences
- Fees' columns read Family, Children, Status, Balance, Paid, Owed, Next due, so an open panel never hides the money.
- DS-kit.html is unchanged (no token changed); the new parts are listed in DESIGN.md's table and drawn on DS-kit in a
  later ticket (that edit needs Nimish's `loop approve DS-kit` again).
- Not in this slice: inline edit of names and notes (its own save-and-log code), receipts/register/leave/my-day beyond
  what the kit gives them.
