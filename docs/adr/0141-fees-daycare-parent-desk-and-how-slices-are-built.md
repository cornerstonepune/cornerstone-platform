# 0141 — Fees, daycare, the parent desk, and how slices are built

Date: 2026-12-06. Status: decided by Nimish in chat on 6 Dec 2026, except lines marked PROPOSED.
Goal: none yet. The page is `docs/loop/notes/school-os.md` (rupee amounts and child counts are kept out of this public repository). PROJECT.md gains its milestones with ADR 0142.

## Decided
1. Fees are a core part of the product. The system handles fees from 2027-28 only; 2026-27 stays as it is; every family starts at zero.
2. No bank-side integration and no payment gateway. Fees are a simple tally: the office records each payment against a family; a bank statement downloaded by hand is uploaded and ticked off; unmatched lines on either side go to a person.
3. The 5% sibling and pay-in-full benefits are on the annual fee, capped per child per year at the amount on the fee sheet.
4. A child's programme next year is the next grade up from the children sheet; the office corrects exceptions.
5. The daycare and after-school site (built by Aseem, a Firebase app) becomes one module here that writes its monthly charge to the fee account.
6. The parent desk has its own WhatsApp number and its own copy of the admissions WhatsApp tool. Admissions is not touched. WhatsApp is the channel for class, grade and personal messages.
7. The school's colours and fonts stay. New School-wing screens are built the Argus way (one rulebook, one kit, three files a screen, a gallery, a build check). Today's screens stay until the curriculum work reaches them.
8. Harness changes apply to every repository on the loop. Front-end tests must not be intricate. He said "Yes, change it" to this rule for the loop plugin: a screen test checks only that the page opens for the right role, the main action works, the right words and numbers show, and a refusal refuses; never sizes, positions, gaps, colours or page structure; at most three checks a screen ticket; hidden tests only for money, privacy, access and database changes. NOT YET DONE in the plugin.
9. By "goal loop" he means Claude Code's `/goal` and `/loop`.
10. Grade 5 pays the Grade 4 fee.
11. Bus or travel is a separate charge with its own invoice for each child who opts in. How it works is not designed.
12. Parents get a portal as well as WhatsApp, showing fees and balance. Whether it takes online payment is not settled; item 2 (no gateway) stands until he says otherwise.
13. The harness gets five repairs made in the tool itself (build folder ready to run; builder starts in its folder; builder checked only on its ticket's files with a retry limit of 2; his approval command saves the approval; the handoff hook reads the last commit). No band-aid instructions. A harness change goes in only if it removes a cause, removes a step or a failure path, and can be measured.
14. One delivery owner: the coordinator, judged only by a scoreboard computed from the live system that no session can edit, with a coverage table and an independent audit. This lives in the harness so every project on the loop starts this way.

## Proposed, not agreed
- One goal per slice run under `/goal`, the nine steps and the memory table (school-os.md).
- The order of slices and the database layout: taken as written for goals 3 and 4 by ADR 0142.

## Why
He wants the running side of the school first, the least code, no fees to a gateway, and a build that does not burn hours on tests. Evidence for item 8: 44 of 257 site test files measure pixel positions; the loop's ticket skill sets no limit on screen tests.
