# Handoff: UX batch B4, parent console (ADR 0213)

Thread "Redesign the parent console". PR 1425 merged 10 Dec (all parent pages on the kit). This PR: titles "Home" and "Fees".

## Done
- Every /parent page and /login/parent on the kit: ParentFrame (trail, foot sign-out), ParentHead, ParentCard (components/parent-frame.tsx), typed actions pay/send/print.
- Home: title "Home", greeting and the one money line under it (u190 now pins title + greeting). Fees tab (/parent/pay) title "Fees" (u165).
- Fees tab: This school year, What is due, How to pay, After you pay, Payments (receipts table, app/parent/receipts/payments.tsx).

## Left / known
- /login/parent has no breadcrumb (P7); the sweep skips /login.
- Not probed with real receipts, timetables or signed notes (the local copy has none).

## Fee statement (ADR 0215, Nimish's yes 10 Dec 12:41 UTC)
- New read-only door pii.parent_statement(parent) (migration 20270403090000, functions only): every charge + payment of the parent's own family, reversed pairs left out, running balance. Hidden test test_parent_statement_hidden.py (5). test_roles WEB_CALLS lists it.
- Fees tab: "Statement" table (app/parent/receipts/payments.tsx StatementTable/statementSoFar) replaces "Payments": charges fallen due + every payment, balance over shown rows ("₹X ahead" when paid ahead). Future instalments stay on the year card (u165 pins "1st instalment" not listed).
- Local probe /parent/pay 12/12 at 390 and 1440. Live check via See as parent still to do after migrate live.

## Fees tab layout (10 Dec, after the live check)
- /parent/pay cards now sit in two stacks (left: This school year, How to pay; right: What is due, After you pay) so a short card leaves no hole; claim form puts Amount and Date side by side. Statement table: receipt number opens from the payment's "What" cell (no Receipt column), fixed widths fit 1440 (date never wraps). Local probe 12/12 at 390 and 1440.
