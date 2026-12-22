# 0281 · The founders' finance setup: legal entities, businesses, and every obligation as a switch

Date: 2026-12-22 · Status: accepted (Nimish, 22 Dec 2026: "i want you to build a fully compliant stuff with all these things as switch on/off -
incl. gst etc."; "also have the entity also as a choice for most items; will help us map income, expenses etc. to the right entities"; "ensure
there is a proper interface for this ; only available for founders"; he pressed "Build the whole plan" on the plan's card)
Goal: none — proved by apps/web/tests/u281-finance-setup.spec.ts, packages/engine/tests/test_finance_setup.py and a live check

## Decision
1. **Where.** School setup › Finance setup (/setup/finance). It is the first of six steps: tags on every charge and claim, bills and the
   profit and loss, salaries and the pay run, GST invoices, and a Tally file per entity follow, each in its own change.
2. **Founders only, twice.** The page asks for the right `finance`, which only the role `owner` starts with; and every door in the database
   asks `finance_may()`: the person holds the role `owner`, whatever right a role is given on Roles and access. The role `founder` has no
   holders today and is not enough.
3. **Legal entity.** A company or trust the school runs through (`pii.legal_entity`). An entity is a fact (who signed the contract, who the
   bill names, whose bank account was paid), not a way to choose where profit falls; so a business moves only with a why.
4. **Business.** The five profit and loss heads: school, daycare, clubs, transport, shared (`pii.finance_business`). Each has the entity used
   when nothing more exact says otherwise, and whether what it sells is taxable under GST. Until chosen it reads "choose one".
   It holds today's answer only: each charge, claim and invoice keeps its own entity and GST answer from the day it is made (step 2), so moving a
   business never rewrites the past.
5. **Switches.** PF, ESI, professional tax, labour welfare fund, TDS and GST, each on or off for one entity from a month
   (`pii.finance_switch`). On needs the registration number. The month is this one or later: a month already over is never changed, so its pay
   run or invoice can always be explained. Rows are only added; the state of a month is the newest row of the latest month at or before it. A
   change answers any change waiting for a later month. The registration number stays in `pii`: `change_log`, which both services read, says
   who changed which switch, for which entity and month, and never the number.
6. **All off.** Nothing reads a switch yet. The code that does reads it for the entity and the month of the pay run or invoice, never "now".

## Why
The school has just passed the size at which some of these apply, and not all apply to both entities or start on the same day. A
per-entity, dated switch lets the whole calculation be built and checked while off, and turned on the month a registration arrives.

## Rejected
- Config rows (`config`): no foreign key to an entity, and no history a past month can be read from.
- Switches for the whole school: a registration belongs to one entity.
- Deciding on or off from the head count or the turnover: whether a law applies is the CA's and the founders' call, not the code's.
