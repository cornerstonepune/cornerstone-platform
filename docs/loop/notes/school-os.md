# School-OS: the brief for the build (6 Dec 2026, night)

**Who decided what.** The wings, the order and the fee rules are Nimish's (ADRs 0140, 0141). On 6 Dec (night) he said: build the whole vertical stack, screens included, from the real children file and the real fee sheets, without waiting on him; then the parent portal and the parent forms. The coordinator's own choices are in ADR 0142 and are his to reverse.

**What he should see in the morning** (the code on live; the real data on this Mac's local database until he loads live, rule 10): the school's real families and children, each family's fee account for 2027-28 with the right amounts, a payments desk, the bank statement tally, a parent's own page with fees and three forms, and the office's list of what parents sent.

## 1. Hard rules (every session, every ticket)
1. **No personal detail in git, ever.** The repository is public. Names, phones, emails, addresses, birthdays live only in the `pii` schema of the database. Tests and seeds use made-up people. Fee amounts from the fee sheets may be in git (his permission, 6 Dec).
2. **No model reads the children file's rows.** It is at `/Users/nimishshah/cornerstone/private/children-details.csv` (heading row is row 5; 29 columns; the xlsx is beside it). Code reads it. A session may look at the heading row and at counts, nothing else. The import prints counts and row numbers, never a name or a number.
3. **Nothing is sent to any parent.** No email, no WhatsApp, no sign-in link, by any session. Parent sign-in is built and tested with made-up parents only.
4. **A merge deploys to live and applies migrations.** Migrations only add new tables, indexes and policies. No existing table is altered, dropped or written. Row level security on every new table.
5. **Money is never edited.** A correction is a new line that reverses the old one. Balance is charges minus payments, worked out by code. Amounts, percentages, caps, dates and fractions are seeded rows, never code.
6. **Wings.** Core (family, parent, enrolment) uses nothing else; School (fees, parent requests) uses Core. Neither imports `w1_bank`, `w2_print`, `w3_read` or `assess`, and those do not import them. Change `workflows.json` first (CLAUDE.md).
7. **Screens.** Ids start `SO-`. Each has a drawing at `design/wireframes/<id>.html` before its ticket; Nimish waived approval-before-code for `SO-*` only (`.loop.json` `waived_screens`; no session adds to that list). Use the site's existing frame, components and tokens (`apps/web/components`, the school's colours and fonts); no new kit tonight. Laptop and phone. Every table says what to notice: a one-line takeaway, worst first, a yardstick on every key number, coloured tags, detail on demand. One screen, one ticket. At most three checks a screen, never layout.
8. **Who may open what.** Office screens open only for the role that today manages Setup; an educator is refused. A parent sees only their own family. Access and money get hidden tests.
10. **Where the real data goes tonight.** This Mac has no connection to the live database (`.env` points at the local one), and the children file may not pass through GitHub. So: make a local database `schoolos` in the local Postgres container (`bin/testdb fresh …/schoolos`; never a database the tests wipe), run the import and the fee command there, and prove the screens against it. Write the exact live-load commands under "For Nimish".
9. **Small code.** Reuse what exists (auth, frame, tables, forms, the upload path) before writing anything. Say in each ticket what it reuses.

## 2. Slice F1: Family record (Core). Scoreboard slice `family-record`
**Says:**
1. Every child in the school belongs to exactly one family.
2. Every family has at least one parent with a phone number.
3. Brothers and sisters are linked through their family.
4. Every child has a programme for 2027-28, proposed as the next grade up, which the office can correct.
5. A child the rule cannot place (top grade, daycare only, leaver, a programme text it does not know) is on a list for the office, never guessed.

**Records:** family; parent (belongs to a family; name and contacts in `pii`; consent for messages); child in family; enrolment for a year (child, year, programme, campus, joining date, new or continuing). The 72 children already in the system keep their ids: the import matches them, it never makes a second child.
**Import:** `engine family import <csv> [--dry-run]`. Families are formed by the first parent's mobile number. The "Programs" column holds class, campus and daycare in one text in 29 spellings: a seeded table maps each spelling; an unmapped one goes on the exceptions list. Run it on the local `schoolos` database after the tickets merge: dry run first, then for real, then check the counts against the file (143 children).
**Screens:** `SO-families` (all families; the exceptions to fix first), `SO-family` (one family: parents, children, next year's programme, correct it).

## 3. Slice F2: Fee account 2027-28 (School). Scoreboard slice `fee-account`
**Says:**
1. Each family's account shows what is owed, what is paid and the balance.
2. The worked examples on the fee sheets come out to the rupee.
3. A new joiner is charged the one-time fee once.
4. The sibling benefit goes to the younger child, on the annual fee.
5. The pay-in-full benefit is on the annual fee.
6. A child's benefits together never pass the cap.
7. A child who joins part-way through the year pays the part-year fee for the month of joining.
8. A payment is never changed: a mistake is reversed by a new line.
9. Every line on an uploaded bank statement is matched to a recorded payment or listed for a person; every recorded transfer with no bank line is listed too.
10. A cheque is recorded at the desk and marked cleared or bounced; a bounced cheque puts the amount back on the balance.

**The fee sheets:** `/Users/nimishshah/cornerstone/cornerstone-admissions/Cornerstone-Gurukul-Fee-Structure-AY2027-28-Existing-Students.pdf` and `…-New-Admissions.pdf`. Read both; seed the bands, heads, three payments and their due dates, the one-time fee and every rule value from them. Their worked examples are the tests for line 2. The grade above the last band pays the last band's fee.
**Records:** fee plan and fee rules (seeded); charge (one line owed by a family for a child: instalment, one-time fee, late fee, benefit as a minus, reversal); payment (amount, date, route: transfer, cheque or cash; proof); bank line; cheque.
**Coordinator's choices (ADR 0142):** late fee is proposed, a charge only when the office confirms; cash is a route with a receipt number; switching and referral benefits are entered by the office with a note; the younger child is the one born later; pay-in-full means the whole year paid by the first instalment's due date; the part-year fee is a seeded table read from the sheet; a match is proposed when amount and date agree and a person confirms.
**After merge, on `schoolos`:** raise the 2027-28 charges for every enrolled child. No payment is invented.
**Screens:** `SO-fees` (one family's account), `SO-fee-desk` (all families: who owes what, overdue first; record a payment), `SO-bank-tally` (upload a statement, confirm matches, the unmatched on both sides).

## 4. Slice F3: The parent's page and what parents send (School). Scoreboard slice `parent-desk`
**Says:**
1. A parent signs in with the email the school holds for them and sees only their own family.
2. The parent sees each child, the fees owed, paid and the balance.
3. A parent can tell the school a child will be absent, with the dates and a reason.
4. A parent can raise a concern or a grievance.
5. Everything a parent sends lands on one list for the office, with who sent it, about which child, and whether it is answered.
6. The office answers and closes each one; the parent sees the answer on their page.
7. A grievance is seen only by the roles named for it, never by an educator.

**Records:** parent request (family, child, kind: absence, concern, grievance; text; dates for an absence; status; the answer). Sign-in reuses the site's existing email sign-in; a parent is a new role bound to one family.
**Built so WhatsApp can feed it later:** one server route takes a request from outside (kind, the parent's phone, text) and files it the same way. Nothing calls it yet.
**Screens:** `SO-parent-home`, `SO-parent-request` (the three forms), `SO-requests` (the office's list; unanswered and oldest first).

## 5. Slice F4: the parent desk on WhatsApp, made ready (no code here)
The desk is its own copy of the admissions tool (`cornerstonepune/cornerstone-admissions`, a fork of wacrm) with its own number (ADR 0141 item 6). A session writes `docs/loop/notes/parent-desk-setup.md`: the exact steps for the morning (copy the repository, its own database and deployment, the test number, the three message flows for absence, concern and grievance, and the route in section 4 it posts to). It creates no account, no repository and no deployment.

## 6. Not tonight
Daycare; receipts and reminders; the task list; goals 0 to 2; any message to a parent; payroll.
