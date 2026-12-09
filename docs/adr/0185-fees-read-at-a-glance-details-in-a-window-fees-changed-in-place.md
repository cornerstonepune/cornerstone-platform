# 0185 — Fees read at a glance: colour on the cell, one list, details in a window, a fee changed in place

Date: 2026-12-08
Goal: none — a look and a rule, proved by `u185-fee-details.spec.ts`, `u147-fee-desk.spec.ts`, `u156-fee-whatsapp.spec.ts` and `u180-receipts-office.spec.ts`.
Status: ACCEPTED (Nimish, 8 Dec 2026, page review of /fees with screenshots of 2026-27 and 2027-28, and of Receipts; issue #1253)
Amends ADR 0179 items 1, 6 and 8 and DESIGN.md §0 rules 3a, 6 and 12. Uses the correction of ADR 0158 (`fee_correct_charge`).

## Context
After ADR 0179 every fee row was tinted, so on a year where most families owe, every row was yellow or pink and nothing
stood out. The paid bar ran across the cell, far from the figure. A child's grade was a chip beside the name. Row actions
were a rupee and a WhatsApp icon. The family's panel was a narrow column with everything in one card; it scrolled inside
itself, so its close button scrolled out of view, and closing waited for the server with no sign on screen: Nimish could
not close it. The list paged 10 at a time (12 pages for 117 families). The year switch was a bold word and a link. A
fee line could be corrected only on a family with an open check. Receipts showed a table and nothing about where a
receipt comes from.

## Decision
1. **No row tint.** Colour sits on the cells that carry it: the state chip, the row's `lead` number (red or amber), the
   paid figure and its bar, and any cell a column tones. A row keeps `data-tone` (it colours the lead number).
2. **Cell colour (conditional formatting).** A `DataTable` column may `tone(row)` its own cell: the state's tint behind it
   and its ink. **Bands** for a share paid or collected: under 50% red, 50% to under 75% amber, 75% and above green
   (Nimish said "greater than 75 or 80%"; 75 leaves no gap). One function computes the band; the bar and the tables use it.
3. **By grade**: % collected toned by its band; Overdue and the age cells toned when above 0 (0–30 days amber, older red).
4. **Families table**: Family, Children, Grade, Status, Balance, Paid, Owed, Next due. Grade is its own column, one line
   per child level with the child's name, in plain words.
5. **Paid**: the figure, then directly under it a short bar in the band's colour and the percent beside it.
   The bar and the percent show the share of the year paid; the **band** is the share paid of what is due so far (steps
   due on or before today), and green when nothing is due yet (amended 9 Dec 2026, Nimish OK'd: a family up to date at
   27% of the year read red, as if late).
6. **Next due**: the amount and the instalment, then the date and how far it is ("in 7 days" amber within the plan's
   due-soon days, "38 days late" red).
7. **One list**: the fee desk shows every family that matches in one list that scrolls under its sticky header; filters
   and search narrow it. Paging stays only for lists that can outgrow a few hundred rows.
8. **Row actions are words**, always visible: "Details" on every row; "Remind" (WhatsApp) on an overdue family not held.
9. **Details opens a large window** (`DetailPanel` `modal`): a native dialog over the page, so the page neither moves nor
   scrolls; its title and Close stay at the top while its body scrolls; Escape and a click outside close it, and the window
   goes at once, the address following. Its sections are tabs: Overview (paid and remaining, instalments, due now, other
   years, needs check, remind, with Record a payment beside it), Fee and instalments (each child's lines, Change),
   Payments (each payment and its receipt; a brought-forward payment says it has no receipt).
10. **Year** is a segmented control labelled "Year".
11. **A fee changed in place**: anyone with the `fees` right changes a family's instalment, late fee or service line from
   Fee and instalments: new amount and why, then a review (old to new, the difference, what the family owes after), then
   Confirm. It goes through `fee_correct_charge`: the old line is reversed and a new one added, both with the reason and
   who; nothing is overwritten, and a mistake is undone by another change. The one-time fee and the sibling benefit are
   not changed here. This is no longer limited to a family with a check.
12. **Receipts say what they are**: a receipt is made by itself when a payment is saved on Fees; nothing is uploaded. The
   page says so, an empty page offers "Record a payment", receipts switched off say so, and a row's actions are words
   (Open, Print).

## Consequences
- The kit change (no row tint, cell tone, modal panel) reaches every table and panel; other pages keep their paging and
  side panel until their own review.
- Receipts stay off on live until the office switches them on (config `fees.receipts`: prefix, start date, first number,
  ADR 0165 item 6). That is a live change and waits for Nimish.
- No database change; no token change.

## Amendment, 9 Dec 2026: the office sends a receipt from Fees
Nimish: "the receipt should also be shown to Karthik sir on the fees page ... don't build automated WhatsApp receipts for
now; but do build an option for Karthik sir to send it the way he is sending the fee update right now."
13. **A receipt is seen and sent from the family.** In Details › Payments each payment with a receipt shows its number
   (linked to Receipts), Print, and one "WhatsApp <first name>" link per parent with a phone: a wa.me link with the
   Receipts page's words filled in (ADR 0165 item 7). The office presses send; the site sends nothing. A payment just
   saved names its receipt in the saved notice, with the same links. Not a table column: the list is already at its width.

## Amendment, 9 Dec 2026: a wrong payment is fixed from Fees
Nimish: "Mistakenly saved ₹50,000 for Kaabi Bhatti (we need to delete this entry) ... we also add edit/delete feature to a
payment entry." On live one transfer (one UTR) had been saved on the wrong family, then again on the right one.
14. **A wrong payment is fixed in place, never deleted** (#1369). In Details › Payments each standing payment (not a
   reversal, not reversed, not brought forward) has **Fix**: **Reverse** (why) or **Correct** (family, amount, paid on,
   mode, reference, bank, for year, why), then a review saying what happens (old → new, the family it moves to, the receipt
   that is cancelled), then Confirm. Reverse adds the negative payment with the reason and who, dated today. Correct
   reverses and records the fixed payment in one transaction, the reversal first, so the new receipt is worked out on the
   corrected balance; the old receipt reads cancelled (`fee_receipt`, unchanged). A payment whose reference is also on
   another standing payment says so in Payments and in the saved notice: a warning, not a refusal, since one transfer may
   pay for two families. No database change: `fee_payment` stays append-only, which is what keeps receipts and bank
   matches true.
