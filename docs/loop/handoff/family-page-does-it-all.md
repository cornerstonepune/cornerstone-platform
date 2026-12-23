# Handoff: everything about a family is done on its own page (23 Dec 2026)

- Asked: Nimish, 23 Dec: from a family's page he could not do the work; he chose "Pages first, test, then menu". This is step 1 of the arrangement in `docs/ux/nav`, on top of PR 1821.
- On `/setup/families/[id]` (and the same body in the Families window): Remind, one WhatsApp per parent, when money is due (the engine's reminder, loaded after the page); every payment has Fix; "What is charged" lists each fee line with Change (for `fee_terms`); Add a charge and transport; WhatsApp a parent through `/setup/families/whatsapp/[parent]`, so the page keeps the number masked; each waiting question in the parent's words with Reply to its ticket.
- The same parts as the Fees window, never copies: `fees/family-pay.tsx`. What an action answers is one list for both, `fees/answers.ts`, which also says which pages a fee form may come back to (`feeHome`).
- Left as is: the Fees window and `/fees/[family]`. They hold the agreed fee, cheque marks and history. Folding `/fees/[family]` into the family's page is the next cut.
- Proof: u290 (5), u145, u146, u147, u148, u155, u168, u169, u170, u180, u185 (fees), u198 (every page and role), u228, u229, u231, u251, u272 green on a fresh local copy. Looked at on 1360 and 390 px. u31 (topics) fails on that copy, on the Assessments page, which nothing here touches; the nightly run decides it.
- Next: one page per child (`/children/[class]/[roll]` into `/growth/[id]`).
