# The whole plan, on one page

**Status: PROPOSED, 6 Dec 2026.** Parts marked AGREED were decided by Nimish in chat. Everything else is a proposal. Nothing is built until he agrees this page, then one page per goal. This page replaces `goal-plan.md` section 3 as the order of work; the detail pages it points to still hold.

## 1. What we are building

One product for the whole school, in one repository, in three wings (AGREED 4 Dec, ADR 0140).

| Wing | Holds | May use |
|---|---|---|
| **Core** | Children, families and parents, staff, classes, the year, the one task list | nothing else |
| **School** | Fees, daycare and after-school, parent messages, the day (timetable, register), gate and bus, staff leave and cover, staff claims and stock | Core |
| **Learning** | Curriculum, question bank, papers, scans, marks, the child's picture | Core |

School and Learning never reach into each other. They pass work through the task list. The build fails if one wing crosses into another.

Outside this repository: the admissions WhatsApp tool (left untouched), a copy of it for parent messages (own number, a test number first, AGREED 4 Dec), payroll (bought, AGREED 4 Dec).

## 2. What is decided

- AGREED: one repository, three wings; no separate front-end repository.
- AGREED: the eight rules of the build (`build-rules.md`). The scoreboard alone says "done"; three states: live, built but not live, not designed.
- AGREED: running side first, curriculum last (4 Dec).
- AGREED: fees are a core part. The system handles fees from 2027-28 only; this year stays as it is. Every family starts at zero (6 Dec).
- AGREED: the daycare and after-school site becomes one module here and feeds the fee account (6 Dec).
- AGREED: the loop's reviewer uses Claude's built-in code review (route B, loop 0.8.5). Built, not proven on a ticket.

## 3. The order of work

One goal at a time until one goes red to green without chasing.

| # | Goal | Done when (checked on live) |
|---|---|---|
| first | Scoreboard | One page shows every goal below as red or green, read from live data |
| 0 | Safe ground | Repository private; nightly run green 7 nights in a row; a real backup restored once |
| 1 | Walls | A crossing between wings fails the build; today's 19 engine crossings and 6 site loops are 0 or named |
| 2 | One task list | Every hand-over between people lands as a task on My Day |
| 3 | Family record | Every child in the school has a family, at least one parent with a phone, and next year's programme; siblings linked |
| 4 | Fee account 2027-28 | Each family's page shows owed, paid and balance; the worked examples on the fee sheet come out to the rupee |
| 5 | Daycare and after-school | A parent books a month; the month's charge lands on the family's fee page; the old site is switched off |
| 6 | Parent messages | Notices, receipts and balance reminders go out on WhatsApp; a parent's reply becomes a task |
| 7 | The day | Timetable for all classes; register for every child |
| 8 | Staff claims and stock | Live |
| 9 | Gate and bus | Needs 6 and 7 |
| 10 | Staff | Leave, attendance, cover, the month's pay file |
| 11, 12 | The year; the head's page | |
| 13 to 15 | Curriculum chain; educator's marks and learning report; lab door | Last |

**Dates that are real.** Seat confirmation of ₹25,000 is due 15 Dec 2026, before any of this exists: the office keeps a list (family, child, amount, date, transfer or cheque) and those become the first lines. The first instalment is due 20 March 2027: goals 3 and 4 must be live and trusted before then. Whether that is reachable is not known until goals 0 to 2 are sized.

## 4. What the data showed (6 Dec)

- The children sheet: 143 children in 131 families, 12 families with two children. The system has 72 children: Playgroup, Nursery and daycare-only children were never in it.
- Filled: child name, gender, parent 1 name and mobile (143 of 143), birthday (142), address (137), parent 2 (137).
- Gaps: no usable child number (6 of 143); date of joining 21 of 143; class, campus and daycare mixed in one text column in 29 spellings; no daycare hours; this year's class only, not next year's.
- Fee sheets 2027-28: five bands, four heads, three payments (seat confirmation, 20 March, 20 November). New joiners add ₹11,000 one-time. Rules: sibling 5% on the younger child, pay-in-full 5%, discounts capped at ₹10,000 a child, late fee ₹100 a day, referral ₹5,000, switching benefit for 3 months, part-year fee for mid-year joiners. Daycare is monthly, per daily hour, by age.
- Daycare site: parents book hours and activities by month with an access code; admin confirms after a cutoff day; five activities at ₹1,500 to ₹1,800 a month; 139 children typed in separately. Its Schedules screen did not load. Anyone can look up a child's access code by name.

## 5. The database

- **No tables move.** The 84 working tables stay where they are. Each gets one owner wing in one list, and the build checks that a wing touches only its own tables and Core's. (PROPOSED)
- **One child, one staff member, one family, everywhere.** Every new table points at Core's numbers, never at a name or free text.
- **Names, phones, emails and addresses live only in the private vault** (`pii`).
- **Money is never edited.** A correction is a new line that reverses the old one.

New records, in plain words:

| Wing | Record | What it holds |
|---|---|---|
| Core | Family | One per household; the fee page hangs off it |
| Core | Parent | Belongs to a family; name and contacts in the vault; consent for messages |
| Core | Child in family | Links each child to a family; this is how siblings are known |
| Core | Enrolment for a year | Child, year, programme, joining date, new or continuing |
| School | Fee plan | Year, programme, heads, instalments and due dates, as seeded rows |
| School | Charge | One line of money owed by a family for a child (instalment, one-time fee, daycare month, late fee, discount as a minus) |
| School | Payment | One line of money received: amount, date, route, and proof (bank line or cheque) |
| School | Bank line | One row of an uploaded bank statement; matched to a payment or waiting for a person |
| School | Cheque | Recorded at the desk; cleared or bounced against a bank line |
| School | Activity | An after-school class: days, times, monthly fee |
| School | Booking | A child's daycare hours and activities for a month; confirmed, then locked |

Balance is always charges minus payments, worked out by code.

## 6. How we build, so it stays systematic

For every goal, in this order:

1. **One page**: what it is for, the screens, the records, and its checks as plain-English sentences. Nimish approves the page.
2. **Wireframes** for its screens. Nimish approves each.
3. **Checks written first**, by a different session from the builder. The builder may not change them.
4. **Build in tickets**, one screen per ticket.
5. **Review** by Claude's built-in review plus the loop's "does it match the ticket" check.
6. **Live**: the goal turns green on the scoreboard only when its checks pass on the live system, on phone and laptop, with real data.

A red scoreboard stops new work.

**Testing (PROPOSED, the main thing still to agree).** The checks are the worked examples Nimish approves, about a dozen per goal, and little else. For fees: Nursery existing child 25,000 + 42,500 + 42,500 = 1,10,000; Grade 3 new joiner 1,76,000; joining in December at 1,50,000 a year pays 75,000; two discounts together never exceed 10,000. Always kept, whatever the change: privacy, who may see what, money, database changes, the wall check. Screen wording and layout get one "page opens" check. Two failures on the same check stop the builder and come back to the planner. Old tests are pruned once, by wing.

## 7. Still open with Nimish

1. The testing rule above: yes or changes.
2. The six harness additions in `build-rules.md`.
3. Parent messages: own copy of the WhatsApp tool, or a second desk inside admissions.
4. Design language: AGREED 6 Dec: keep the school's colours and fonts. AGREED 6 Dec: build screens the Argus way (its `docs/design/v2/` UX-RULES, LANGUAGE and KIT pages): one rulebook, one kit of parts, every screen as three files (what it shows, how it is laid out, sample data), a gallery to approve screens on sample data, and a build check that fails a screen drawn outside the kit. Scope AGREED 6 Dec: new School-wing screens only; today's 56 approved screens stay until the curriculum work reaches them. Argus is React with Vite and this site is Next.js, so kit parts are adapted, not copied; no part has been tried yet.
5. Fees: is the 5% sibling and pay-in-full benefit on the annual fee or on the instalments; is the late fee automatic or the office's call; how the switching benefit is proved; is cash ever taken; who matches payments each day.
6. Daycare: who built the site and can past months be exported; what "travel requested" means; how parents are billed from it today.
7. Next year's programme for each child, and who is continuing.

## 8. Not known

- Reuse check for fees, done 6 Dec (web search only, about 5 minutes; nothing confirmed with a vendor). Three routes:
  - **The school's own bank.** The fee sheet's account is with ICICI. ICICI's "eCollection" gives each payer a virtual account number and reports which payer each transfer came from. That would do the matching for transfers. Price, minimums and report format not known: Nimish to ask the bank. PROPOSED as the first choice.
  - **A payment provider** (Razorpay Smart Collect): the same idea, an account number or UPI ID per family. Price for this product not found.
  - **A ready-made school system** (OpenEduCat fees, LGPLv3, on Odoo): has heads, instalments and a ledger, but it is a whole second system with its own child list and its own technology. Not recommended: it breaks "one child, one family, everywhere". Its upkeep was not checked.
  - Either way the fee account itself (charges, payments, balance) is small and is built here; cheques are still recorded at the desk. Without per-family numbers the fall-back is the uploaded bank statement with a match-by-hand list.
- How long goals 0 to 2 take, so whether 20 March is reachable.
- How many of the 84 tables are shared awkwardly between wings; the owner list is not written.
- The daycare site's schedules, parent page and stored data were not seen.
- Loop 0.8.5 on a real ticket.

## 9. How each slice is built: the goal loop (PROPOSED 6 Dec, he asked for vertical slices in goal loops)

A slice is one thing a person can do end to end on live: its screen, its rules, its records and its checks. The repository already has the goal-file format (`goals/*.yaml`: his words under `says`, each `proved_by` a named check, and `criteria` as commands with an expected result). 300 such files exist for the old work; the new work gets ONE goal file per slice with about a dozen `says`, plus a `live` criterion read by the scoreboard.

Steps for every slice, with the skill used:

| Step | What happens | Skill | His part |
|---|---|---|---|
| 1 Grill | Every open decision of the slice is asked until none is left | `grill-with-docs` (Matt Pocock, vendored in the loop) | answers |
| 2 Words and decisions | New terms into GLOSSARY, decisions into ADRs | `domain-modeling` | none |
| 3 Slice page and goal file | One page; the goal file with worked examples as `says` | `to-spec` | approves the sentences |
| 4 Reuse check | Five minutes: is there something to use instead of building | `research` | none |
| 5 Screens | Wireframes from the kit, shown in the gallery on sample data | `impeccable` | approves each screen |
| 6 Tickets | One ticket per screen, checks written first by the planner | `loop-ticket` | none |
| 7 Build | Builder works until the checks pass; two failures on one check stop it | `tdd`, `diagnosing-bugs` | none |
| 8 Review | Claude's built-in review, then "does it match the ticket" | `code-review` | none |
| 9 Live | Staging, his go, production, the goal's live check turns green | `loop-release` | says go |

Why the sum of the slices is the product, and where it could still fail:
- Every capability sits in exactly one slice (section 3). Anything in no slice is not built: the list must be complete, and he signs it.
- Every hand-over between slices is a `says` line in the later slice's goal file (fees read the family record; daycare writes a charge to the fee account; a parent's reply becomes a task).
- Five whole-journey checks run on live after the slices they touch: a new child joins in December; a family with two children pays one instalment by cheque and one by transfer; a daycare month is booked, charged and paid; a parent's question is answered and closed; a child's day from gate to pickup.
- What this does not prove: that the school likes using it. Only people using it on real data shows that.

Memory, so nothing is lost between sessions:

| What | Where | Rule |
|---|---|---|
| Is it done | The scoreboard, read from live | The only source of "done" |
| The plan | This page | One page |
| A slice | Its page and its goal file | A session reads only these two |
| A decision | `docs/adr/` | Same session it is made |
| Where we stopped | `HANDOFF.md` | Under 30 lines |
| A mistake | `LESSONS.md` | Each with the guard that stops a repeat |
| A word | `GLOSSARY.md` | Used exactly |
| His preferences | Claude's memory folder | Not in the repository |

One slice per session. Past sessions: 1,241 transcripts on this Mac (1.4 GB). No GitHub tool for reviewing them met the reuse bar on 6 Dec (0 to 14 stars, or no licence and stale); Claude Code's own `/insights` command does this job and only he can type it.

**Correction, same evening: what he means by "goal loop".** He means Claude Code's own `/goal` and `/loop` commands, not only the goal files. Read from the official docs on 6 Dec:
- `/goal <condition>` keeps the session working turn after turn until a separate, fresh model judges the condition met (or impossible, or a turn errors). Only he can type it. The docs advise a measurable end state, a stated check, constraints and a turn limit.
- `/loop` re-runs a prompt on a timer. It is for waiting and polling (a nightly run, a deploy), not for building.
- PROPOSED fit: steps 6 to 9 of each slice run under one `/goal`, whose condition is the slice's goal file: "every criterion in goals/<slice>.yaml passes, the slice's line on the scoreboard is green on live, nothing outside the slice's files changed; stop after N turns". The judge is a model reading the session, so the condition must name commands whose printed result settles it; a sentence a model could wave through is not a condition. `/loop` watches the nightly run for goal 0.
- Risk to guard: `/goal` will keep spending until the condition is met. The turn limit and the "two failures on one check stop the builder" rule are what keep it from burning hours.

## 10. Decided by Nimish, 6 Dec (night). These close items in section 7.

- **Harness changes apply across the board**, to every repository on the loop, not only this one.
- **Front-end tests must not be intricate.** Evidence read 6 Dec: the loop's ticket skill says nothing about what a screen test may check and asks for visible plus hidden tests on every ticket; 44 of the site's 257 test files measure pixel positions (136 measurements). PROPOSED rule for the plugin: a screen test may check only that the page opens for the right role, the main action works, the right words and numbers show, and a refusal refuses. It may never check sizes, positions, gaps, colours or page structure; the kit holds the look and he approves it by eye on a screenshot. At most three checks per screen ticket; hidden tests only for money, privacy, access and database changes.
- **Next year's programme is the next grade up** from the sheet. The system proposes it; the office corrects leavers and exceptions. Not covered by the fee sheet: the 1 child now in Grade 4 (Grade 5 has no fee band), and the 10 daycare-only children (no grade).
- **The 5% benefits are on the annual fee**, not the instalment. With the ₹10,000 cap: Grades 2 to 4 at ₹1,65,000 give ₹8,250 for one benefit and ₹10,000 (capped from ₹16,500) for both.
- **Parent desk: its own WhatsApp number and its own copy of the tool**, separate from admissions. WhatsApp stays the channel: class, grade and personal messages.
- **No bank-side integration and no payment gateway.** Section 8's ICICI and Razorpay routes are dropped. Fees are a simple tally: the office records each payment against a family; the bank statement, downloaded by hand, is uploaded and ticked off against those entries; anything unmatched on either side is listed for a person.
- **Daycare site was built by Aseem**, not available now. The module is designed from what was read on 6 Dec.
