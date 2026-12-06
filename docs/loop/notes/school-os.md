# School-OS: what is being built, and the two slices in hand

**Status:** the wings, the order and items marked AGREED are Nimish's (ADRs 0140, 0141). The rest was decided by the coordinator on 6 Dec (night) after he said to build without waiting on him (ADR 0142); he can reverse any of it.
**This repository is public.** No rupee amount from the fee sheet, no count of children, no name and no phone number goes into git: not in code, seeds, tests, ADRs or handoffs. Rules are built and tested on made-up bands ("Band A", "Band B") and made-up amounts. The real fee sheet and the real children are loaded on live later, on his go.

## 1. One product, three wings (AGREED, ADR 0140)
| Wing | Holds | May use |
|---|---|---|
| Core | children, families and parents, staff, classes, the year, the task list | nothing else |
| School | fees, daycare and after-school, parent messages, the day, gate and bus, staff | Core |
| Learning | curriculum, question bank, papers, scans, marks | Core |

School and Learning never import each other. New School and Core code must not import `w1_bank`, `w2_print`, `w3_read` or `assess`, and those must not import it.

## 2. Order (AGREED: running side first)
Goals 0 to 2 (safe ground, walls, one task list) are not built yet and do not block the records below. In hand now: **goal 3 Family record**, then **goal 4 Fee account 2027-28**. Next: goal 5 Daycare and after-school.

## 3. Rules that hold for every record
- One child, one family, one staff member everywhere: new tables point at Core's ids, never a name or free text.
- Names, phones, emails, addresses live only in the `pii` schema.
- Money is never edited. A correction is a new line that reverses the old one. Balance is always charges minus payments, worked out by code.
- Nothing structural in code: bands, heads, instalments, due dates, percentages, caps and fractions are seeded rows.

## 4. Slice F1: Family record (Core), records and rules
**Says (these become scoreboard lines, slice `family-record`):**
1. Every child in the school belongs to exactly one family.
2. Every family has at least one parent with a phone number.
3. Brothers and sisters are linked through their family.
4. Every child has a programme for next year, proposed as the next grade up, which the office can correct.
5. A child the rule cannot place (top grade, daycare only, leaver) is on a list for the office, never guessed.

**Records:** family; parent (belongs to a family; name and contacts in `pii`; consent for messages); child in family; enrolment for a year (child, year, programme, joining date, new or continuing).
**Rules:** an import reads the children-sheet export (CSV) and groups children into families by the first parent's mobile number; a row it cannot place goes on the exceptions list. Next year's programme is the next grade up. The grade above the last fee band pays the last band's fee (ADR 0141 item 10).
**Not in this slice:** screens (section 6), loading real children on live.

## 5. Slice F2: Fee account 2027-28 (School), rules and tally
**Says (slice `fee-account`):**
1. Each family's account shows what is owed, what is paid and the balance.
2. The worked examples on the fee sheet come out to the rupee. (Live check, after the real sheet is loaded; tests use made-up bands.)
3. A new joiner is charged the one-time fee once.
4. The sibling benefit goes to the younger child, on the annual fee.
5. The pay-in-full benefit is on the annual fee.
6. A child's benefits together never pass the cap.
7. A child who joins part-way through the year pays the part-year fee for the month of joining.
8. A payment is never changed: a mistake is reversed by a new line.
9. Every line on an uploaded bank statement is matched to a recorded payment or listed for a person; every recorded transfer with no bank line is listed too.
10. A cheque is recorded at the desk and marked cleared or bounced; a bounced cheque puts the amount back on the balance.

**Records:** fee plan (year, band, heads, instalments, due dates) and fee rules, as seeded rows; charge (one line owed by a family for a child: instalment, one-time fee, late fee, benefit as a minus, reversal); payment (amount, date, route: transfer, cheque or cash; proof); bank line (one row of an uploaded statement: matched or waiting); cheque.
**Decided by the coordinator (ADR 0142):** the late fee is worked out and proposed, and becomes a charge only when the office confirms it; cash is a route like cheque, with a receipt number; the switching benefit and the referral benefit are entered by the office with a note, as minus lines; the younger child is the one born later; pay-in-full applies when the whole year is paid by the first instalment's due date; the part-year fee is a seeded table (month of joining to a fraction of the annual fee); matching proposes a pair when amount and date agree and a person confirms it.
**Not in this slice:** screens, the parent portal, receipts on WhatsApp, daycare charges (goal 5 writes them into the same charge table), loading the real fee sheet.

## 6. Screens, drawn for Nimish to approve (no site code before he approves each)
Family list with the exceptions to fix; one family's page; one family's fee account; record a payment; bank statement match list. Laptop and phone. The school's colours and fonts. They are built the Argus way once approved (ADR 0141 item 7).

## 7. Safety on live
A merge to main deploys the site and applies its migrations to the live database. So:
- A migration in these slices only **adds** new tables, indexes and policies. It never alters, drops or writes rows in a table that exists today.
- Every new table has row level security on, with no access for a role the slice does not name.
- No real child, family, parent or fee data is loaded on live by any session. That waits for Nimish.
