# 0142 — Family record, fee account and the parent's page are built in one night, screens included

Date: 2026-12-06 (night). Status: items 1 to 5 decided by Nimish in chat; items 6 to 9 decided by the coordinator and his to reverse.
Goal: none — the goals are the `scoreboard.json` lines of slices family-record, fee-account and parent-desk (PROJECT.md M8, M9, M10). The brief: `docs/loop/notes/school-os.md`.

## Context
ADR 0141 left the slice order and the database layout as "proposed". On 6 Dec (night) Nimish asked for substantial building overnight: "build the whole vertical stack for me to actually see tomorrow", from the children file and the fee sheets, then the parent portal and the parent forms (absence, concern, grievance), reusing the admissions WhatsApp tool for the parent desk.

## Decided by Nimish
1. Build without waiting on him. The repository stays public until it is live.
2. The real children file and the real fee sheets are used to make the database. Fee amounts may be in git.
3. Screens are built tonight. Asked how to handle his own rule (no screen code before he approves the drawing), he chose: waive it for the new School-OS screens only; the drawing still comes first; his approval comes after. Recorded as `.loop.json` `waived_screens: ["SO-*"]` (loop 0.8.7). No session widens that list.
4. The parent's page and the parent forms are in scope tonight; the WhatsApp desk is made ready for a test number in the morning.
5. This repository moves to loop 0.8.7's rules: 2 tries, `scoreboard.json`, no layout-measuring tests (ADR 0141 items 8, 13, 14).

## Decided by the coordinator
6. Personal details never enter git even though the repository is public: database only (`pii`). No model reads the children file's rows; code does.
7. Nothing is sent to any parent by a session. Parent sign-in uses the email on the family record through the site's existing email sign-in; it is tested with made-up parents.
8. Migrations only add. This Mac holds no connection to the live database, so tonight the real families, enrolments and 2027-28 charges are loaded into a local database on this Mac (`schoolos`), where he can see the screens on real data; the same two commands load live in the morning with him. No payment is invented.
9. Fees, the open questions, answered the careful way: late fee proposed and confirmed by the office; cash is a route with a receipt number; switching and referral benefits entered by the office with a note; the younger child is the one born later; pay-in-full means the whole year paid by the first instalment's due date; the part-year fee is a seeded table from the sheet; a bank match is proposed and a person confirms. New screens use the site's existing kit tonight; the Argus way (ADR 0141 item 7) is not started.

## Why
Each careful answer costs nothing to reverse: a confirm step can be removed, a seeded row changed, a screen redrawn. Waiting costs a night against a first instalment due on 20 March 2027.

## Not decided here
Whether the portal takes payment; daycare's design; goals 0 to 2; when parents are first told about the page.
