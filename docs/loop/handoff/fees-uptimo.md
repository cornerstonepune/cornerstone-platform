# Handoff — plan: fees is its own portal at /fees (ADR 0151), 7 Dec 2026

Done here: ADR 0151 (renumbered from 0150, which is PR 1103's); the look comes from ADR 0153's design system (no tokens here); migration
`20270301100000_fee_due_soon.sql` (`fee_plan.due_soon_days`, 15, add-only); wireframes SO-fee-desk v2 and SO-fee-upload
(new), SO-bank-tally's route note. Nimish approved the drawing (canvas Gb6KjXAsg2UtauQUk5yDBD) on 7 Dec.
Tickets: #1104 (desk at /fees, seed plan/t1104: u147 rewritten, u148/u149 on /fees paths) and #1105 (upload, seed plan/t1105:
u154 + hidden u154). They build in parallel; #1104 merges first (it moves the pages #1105's links point at).
Checked: bin/check green, the migration applied to a test database (2027-28 → 15).
Next: merge this PR (a live migration: wait for migrate live + deploy engine), then build #1104 and #1105.
Waiting: Nimish re-approves the redrawn drawing (slim number row). Unverified: the look on a phone; whether Nimish wants "Fees" in the top bar (not asked).
