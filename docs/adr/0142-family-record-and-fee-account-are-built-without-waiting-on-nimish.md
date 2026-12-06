# 0142 — Family record and fee account are built without waiting on Nimish

Date: 2026-12-06 (night). Status: decided by the coordinator on Nimish's instruction ("develop through the night; why so much dependency on me"). Each line below is his to reverse.
Goal: PROJECT.md M8 (Family record) and M9 (Fee account 2027-28). The page: `docs/loop/notes/school-os.md`.

## Context
ADR 0141 left the slice order and the database layout as "proposed", and five fee questions open. Nimish asked for substantial building overnight and said the plan was clear enough. Two limits stay: he approves each screen by eye before site code (the build enforces it), and this repository is public.

## Decision
1. The order of slices and the records in `school-os.md` sections 4 and 5 are taken as written for goals 3 and 4. Goals 0 to 2 do not block them.
2. Built first: records, rules and the engine's commands, with their checks. Screens are drawn for his approval and built after it.
3. No rupee amount from the fee sheet, no count of children and no personal detail enters git. Rules are tested on made-up bands and amounts. Every amount, percentage, cap and fraction is a seeded row, loaded from the real sheet on live on his go.
4. Migrations in these slices only add. No existing table is altered, dropped or written. No real data is loaded on live by a session.
5. Fees, the open questions, answered the careful way:
   - Late fee: worked out and proposed; a charge only when the office confirms it.
   - Cash: a route like cheque, with a receipt number.
   - Switching and referral benefits: entered by the office with a note, as minus lines.
   - Younger child: the one born later.
   - Pay-in-full: the whole year paid by the first instalment's due date.
   - Part-year fee: a seeded table, month of joining to a fraction of the annual fee.
   - Matching a bank line to a payment: proposed when amount and date agree; a person confirms.
6. Families are formed from the children-sheet export by the first parent's mobile number. A row that cannot be placed is listed for the office, never guessed.
7. This repository moves to loop 0.8.6's rules in the same change: 2 tries, `scoreboard.json`, no layout-measuring tests (ADR 0141 items 8, 13, 14).

## Why
The careful answer to each open question costs him nothing to reverse: a confirm step can be removed, a seeded row can be changed. Waiting costs a night against a first instalment due on 20 March 2027.

## Not decided here
Whether the portal takes payment; the parent desk; daycare's design; goals 0 to 2; loading real data.
