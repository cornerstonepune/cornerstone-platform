# ADR 0228: an agreed fee replaces a child's instalments, set by a person who holds "Agreed fees"

Status: accepted (Nimish 14 Dec 2026, decision card: "Build; parent also sees concession")
Goal: none — a money rule proved by packages/engine/tests/test_fee_agreement.py and apps/web/tests/u228-agreed-fee.spec.ts
Ticket: #1592

## Context
Nimish, 14 Dec: at admission he and Akanksha agree a lower fee with some families (₹1,50,000 → ₹1,30,000) and sometimes
their own instalments (how many, how much, by when). The console raises fees from the plan (ADR 0219) and the only change
today is one line at a time (`fee_correct_charge`, ADR 0185 item 11), which cannot add or drop an instalment.
`fee_due_steps` groups a child's lines by `due_on`, so the desk, reminders, the pay link (ADR 0227) and the parent's page
already follow whatever lines a child has. Negative lines (benefits) come off the earliest steps.

## Decision
1. **One table, append-only.** `fee_agreement` (plan, family, child, school_fee, agreed_fee, reason, set_by, staff,
   supersedes). One current agreement per child and year; a new one supersedes the last and keeps the first school fee.
   `fee_charge.agreement_id` marks the lines an agreement wrote.
2. **One door:** `public.fee_agree(family, child, year, agreed, reason, lines, actor)`. Lines already due (school day)
   stay. The child's future instalment lines and live sibling line are reversed (note "Agreed fee: <reason>") and the
   new lines added. Kept + new must equal the agreed fee exactly; every new line is after today with a name and an
   amount above 0. Refused, nothing written: a year the school does not compute, a pay-in-full family, a child not
   charged yet, no reason, and a change that leaves the year's balance below zero and lower than before (a refund is
   decided on its own).
3. **New right "Agreed fees"** (`fee_terms`, sensitive, office group), given to owners. Akanksha gets it through her
   role on Roles and access. The editor shows only to holders; everyone with `fees` sees the agreed fee and its history.
4. **The parent sees** the school's fee, the concession and the agreed fee, with the dates (`pii.parent_fee_terms`).
   Never the reason.
5. **The rules leave an agreed child alone** (amends ADR 0178): reprice updates the programme but not the lines and says
   so; the sibling benefit is neither added to nor expected for an agreed child. The agreed fee is what was agreed.

## Rejected
- Editing lines one by one (ADR 0185): cannot add or drop instalments, leaves no single "agreed" record.
- A discount line on top of the plan's lines: the instalment dates could not change, and reprice would recompute it.
- Showing the parent only the agreed fee: Nimish chose to show the concession.

## Amendment 1 (14 Dec 2026): only the founders change a fee line
Nimish, 14 Dec: "the ability to change the fees from the default that the system calculates should only be with the
founders"; the office (Kartik, Lakshmi) keeps Fees. So **Change** on a fee line (ADR 0185 item 11, `correctCharge` ->
`fee_correct_charge`) now needs `fee_terms` as well as `fees`, on the Fees drawer and on `/fees/[family]`; without it the
line shows with no Change. The action refuses without the right, not only the button. Everyone with `fees` still sees
every line, records payments and marks checks. A "Needs a check" that needs a different amount goes to a founder.
Tests that change a line sign in as an owner (`tests/owner.ts`); u231 pins both sides.

## Amendment 2 (16 Dec 2026): the fee plan window
Nimish, 16 Dec, after Akanksha's first real use (Mownika): "a very weird interface"; the amounts went behind Remove (the
editor sat inside the ~620 px fee table, auto columns) and there was no Save she could see (Review change, then Confirm).
Redrawn, mock approved ("build"):
- **Set agreed fee opens the kit Dialog** (wide), not a form inside the table. One list: one-time fees and lines already
  due stay, with their state (paid green, overdue red); instalments to come in fixed-width columns; one **Save fee plan**.
- **Spread:** a typed amount is "you set"; the other instalments to come share what is left of the agreed fee, evenly,
  whole rupees, the last takes the rest; changing the fee, adding or removing a line spreads again. "Back to the school's
  plan" restores the lines. Rows stay in date order; a row still called "Nth instalment" is renumbered to its place.
- **What the parent sees** beside it: school's fee, concession, agreed fee and every line with its date (item 4).
- Unchanged: public.fee_agree and its rules; a new line is due after today. A new joiner's first lines are already dated
  the day they are raised at admission (plan.schedule: `raised_on` for a NEW child), not the plan's 15 Dec.
- (16 Dec, later) **Fee and instalments shows the plan as it stands.** A cancelled line and its reversal net to nothing:
  both go to a closed "History" fold at the end of the table, with their reason. A reason never sits in a current row;
  the agreed fee's "who and why" is one line (full text on hover). Rows in date order. Nimish: "what the f is this"
  after the 16 Dec reprice listed every reversed pair inline.
