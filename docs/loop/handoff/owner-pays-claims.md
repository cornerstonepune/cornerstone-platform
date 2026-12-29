# Handoff: an owner can pay a claim (page check 30)

Branch `plan/owner-pays-claims`.

## What was wrong
The three founders hold the role `owner` on the live console (ADR 0174, point 8), and nobody holds `founder` (ADR 0281, point 2). The money rules are a ladder that ends at `founder`, and `owner` is not on it. Who was meant is written in `docs/notes/CP-76.md`: "Nimish: the three co-founders hold the power". So nobody could pay a claim, approve equipment or an event budget, or change the money rules, and "Claims to pay" opened on "Not for you". No claim had been filed on live, so nothing was held up.

## Done
`money_rules.rank` puts an owner on the ladder's top step, whatever the rules call it. A rule set still has to end at a role of its own: `problems` refuses one that names `owner` (found by the review). The rules row itself is not touched, and nobody else's step moves. Nobody approves their own claim, an owner included.

## Checked
`test_money_rules` (an owner holds every capability, may change the rules) and `test_money_approval` (an owner approves and pays, never their own claim), with the queue's and the rules' route tests.
