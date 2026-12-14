# ADR 0230: an admitted child's fee is raised at the handover, and Fees shows the new joiners

Status: accepted (Nimish 14 Dec 2026: "let her account get created with the required child details, and her current fee
and default instalment be visible on the fee portal; in the fee portal we can have some filter around parents joining")
Goal: none — proved by packages/engine/tests/test_admissions_admit_fees.py and apps/web/tests/u230-fee-new-joiners.spec.ts
Ticket: #1598. Amends ADR 0219 item 5.

## Context
ADR 0219 placed an admitted child but wrote no money: "fees are raised as for any child (`engine fees raise`)". Nothing
runs that command after a handover, so an admitted family showed nothing on Fees until someone ran it by hand on live.
Nimish wants the new family's fee and its default instalments on Fees as soon as the child is admitted, and a way to
see the families joining.

## Decision
1. **The handover raises the fee.** The admissions route (`POST /admissions/admit`), in the same transaction and once
   per lead, calls `charges.raise_admitted(family, child)` after `family/admit.admit` placed the child (not when the
   child stays in another family): `charges.raise_year(label, family=<the family>)` for each year the child is placed
   in whose `fee_plan.rules` is `computed`. Core (`engine/family`) still imports only the base; the route is allowed to
   open the fee account (tests/test_layout.py). A copied year (ADR 0158) is the office's sheet and is left alone. It is
   the same idempotent raise: a child already charged is skipped, the sibling benefit follows its rules, an agreed fee
   (ADR 0228) is never touched. Still nothing is sent to a parent.
2. **Fees › Joining: "New joiners in <year>".** A filter beside Class and Overdue age: the families with a child whose
   programme for the year shown has intake `new` (an admitted child is placed so, ADR 0219 item 4). No new data.

## Rejected
- A nightly `engine fees raise`: the office would wait a day, and a raise of every family every night is load for a
  handful of admissions.
- A "New" tag kept by hand: intake already says it.
