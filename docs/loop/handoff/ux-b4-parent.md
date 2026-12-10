# Handoff: UX batch B4, parent console (ADR 0213)

Thread "Redesign the parent console". PR 1425 merged 10 Dec (all parent pages on the kit). This PR: titles "Home" and "Fees".

## Done
- Every /parent page and /login/parent on the kit: ParentFrame (trail, foot sign-out), ParentHead, ParentCard (components/parent-frame.tsx), typed actions pay/send/print.
- Home: title "Home", greeting and the one money line under it (u190 now pins title + greeting). Fees tab (/parent/pay) title "Fees" (u165).
- Fees tab: This school year, What is due, How to pay, After you pay, Payments (receipts table, app/parent/receipts/payments.tsx).

## Left / known
- Payments lists receipts only (pii.parent_receipts); money paid before receipts began is said in words. A full statement (every charge and payment) needs a new pii door = migration = Nimish's OK.
- /login/parent has no breadcrumb (P7); the sweep skips /login.
- Not probed with real receipts, timetables or signed notes (the local copy has none).
