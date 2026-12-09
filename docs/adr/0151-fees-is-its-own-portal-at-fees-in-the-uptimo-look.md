# 0151 — Fees is its own portal at /fees, in the Uptimo look, with a payment recorded from its row and many payments uploaded at once (amends ADR 0144's screens)

Date: 2026-12-07
Goal: none yet — screen and upload changes, proved by browser tests u147 (rewritten), u149 (moved) and u154, and the hidden u154 test, when built.
Status: accepted (Nimish, 7 Dec 2026, on the live /setup/fees: "better the scrolling … some red, amber, green, or some kind of
actionable tagging … I'm not able to see what the other columns are … here only we should have the ability to record what has been
paid … upload in bulk … CSV … family name, the amount, and the date … optional … mode of payment or the bank account details … NEFT …
unique ID … this page should be /fees. Why are we putting it in setup? … We agreed that we bring in the rules from the [Uptimo] part,
and we'll use the design language, colors, and everything from here." Then he approved drawing "Fees: new desk and bulk upload"
(claude.ai artifact Gb6KjXAsg2UtauQUk5yDBD; wireframes SO-fee-desk v2 and SO-fee-upload) on the decision card.)

## Context

The F2 fee desk (ADR 0144, PR 1072) went live under Setup, in the platform's own look. The office's first use showed four gaps: the last
column ran off the screen, nothing said which families need a call, a payment was recorded in a form above the table rather than on the
family's row, and the payments already received had to be typed one by one. Nimish's design language for new screens is Uptimo v2 (his
argus repo: docs/design/v2/UX-RULES.md and apps/web/src/ui/tokens.css), not the platform's "B rich" kit.

## Decision

1. **Routes.** The desk is `/fees`; the bank tally moves to `/fees/bank`; the bulk upload is `/fees/upload`. The old addresses redirect:
   `/setup/fees` → `/fees`, `/setup/fees/bank` → `/fees/bank`, `/setup/fees/<family>` → `/fees/<family>` (the family's full
   account, SO-fees, moved unchanged; the drawer links to it). The Setup card links to `/fees`. Who may open them is unchanged (the office: `namesMayShow`; an educator gets the "not yours" page).
2. **The look is Uptimo v2, through the one design system (ADR 0153).** No colour or token of fees' own: the pages use the site's
   token names, whose values ADR 0153 switches to Uptimo's for every screen (Nimish, 7 Dec), and the shared components it adds
   (compact stat row, status tag, sticky-header table) beside `data-table.tsx`, `ui/button.tsx`, `form.tsx`, `detail-panel.tsx`.
   Uptimo's rules apply: a verdict sentence first; then **one slim row of four numbers**, not tall cards (Nimish, 7 Dec: "the size of
   these cards … it's too big … we should be optimizing for the space of the tables"), each number a link that filters the table;
   one primary action; status as a tag (tint + ink + icon + word, never colour alone); numbers right-aligned and tabular; Indian
   grouping; DD-Mon-YYYY dates; 44px targets; 10 rows a page with "1–10 of 131". RAG tags use `--state-late`, `--state-wait`,
   `--state-ok` with their `-bg`.
3. **Every column shows.** Family (first parent's name, under it the parent's full name), Children (first name and grade), Status,
   Next due (instalment and date, under it the amount), Owed, Paid, Balance, and the row's Record payment. The table scrolls inside its card
   with a sticky header; on a narrow screen it scrolls sideways, never cuts a column.
4. **Status tags (red / amber / green), computed by code from the charges, payments and today:**
   - **Overdue** (red): an instalment's date has passed and the payments do not cover it (the F2 `overdue > 0`).
   - **Due in N days** (amber): not overdue, and the next uncovered instalment falls within the plan's `due_soon_days`.
   - **Paid in full** (green): balance 0 or less.
   - **Up to date** (green): everything else.
   `due_soon_days` is a new column of `fee_plan` (seeded 15; a threshold is a row, never code). Sorted: Overdue, Due soon, Up to date, Paid
   in full; then the largest balance. The four filter chips are those four tags plus All, each with its count.
5. **A payment is recorded from its row.** The row's "Record payment" (and a click on the row) opens a right-hand drawer, in the URL as
   `?drawer=<family>`: the family's owed, paid and balance, the form, its instalments with their state, and its payments. The form and its
   refusals are F2's `recordPayment` unchanged (amount > 0, a date, transfer / cheque / cash, a cheque or cash needs its reference); the
   top "Record a payment" button opens the same drawer with a family picker. UPI is recorded as a transfer.
6. **Many payments at once: `/fees/upload`.** A CSV with a header row; columns `family`, `amount`, `paid_on` required; `child`, `mode`,
   `reference`, `bank` optional (mode blank = transfer). A template is downloadable. Amounts may carry ₹ and commas; dates are DD-MM-YYYY
   or YYYY-MM-DD. At most 500 rows. Nothing is saved before the person presses "Save N payments". Each row is checked and shown as:
   - **Ready** (green): one family matches. `family` matches a family when it equals, ignoring case and spaces, a parent's last name, a
     parent's full name or a child's full name in that family; `child`, when given, keeps only families with a child of that first name.
   - **Pick the family** (amber): more than one family matches; the person picks one on the row, or the row is left out.
   - **Already recorded?** (amber): the same family, amount, date and reference (blank equal to blank) is already a payment, or an earlier
     row of the file; left out unless the person ticks it.
   - **Can't be saved** (red), with the reason: no family matches; the amount is not a number above 0; the date is not a date or is after
     today; the mode is not transfer, cheque or cash; a cheque or cash row has no reference.
   Saving re-checks every row on the server (the browser's preview is never trusted) and writes all chosen rows in one transaction, each
   as an ordinary `fee_payment` (recorded_by the person), or none. The rows that can't be saved can be downloaded as a CSV to fix. The file
   is read in memory: never stored, never logged; names in it are compared with `pii` and not written anywhere.
7. **Not in this decision:** the bank tally creating payments from a statement's credits (today it only matches payments already
   recorded). Claude recommended it as the next step, because NEFT money is already in the statement with its UTR; Nimish has not decided.

## Consequences

- One add-only migration (`fee_plan.due_soon_days`). No change to the account's rules: the upload and the drawer write the same
  `fee_payment` rows the F2 form wrote, so the ledger, the bank tally and the parent's page read them unchanged.
- u147 is rewritten for `/fees` (its tags proved on families charged relative to today, so no test depends on the calendar);
  u148 and u149 follow the family page and the bank tally to `/fees/<family>` and `/fees/bank`. New u154 proves the upload: the preview's
  four kinds, the save, and a refused row recording nothing; its hidden twin proves a duplicate and a second school's family are never
  written.
- The look follows ADR 0153's tokens and components; fees adds none of its own.
