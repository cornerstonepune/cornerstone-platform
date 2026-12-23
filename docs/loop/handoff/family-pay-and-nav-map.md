# Handoff: a payment recorded on the family's own page, and the console's map (23 Dec 2026)

- Asked: Nimish, 23 Dec: from a family's page there was no place to record a payment or send its receipt; and one objective way to map and score the whole console.
- Family page (`/setup/families/[id]`, and the same body in the Families window): Record a payment opens the Fees page's own form in a window (`fees/pay-form.tsx`, moved out of `drawer.tsx`, one form for both), saves through the same `recordPayment`, and answers on the family's page with the receipt ready to send. The Fees tab lists every payment with its receipt and the WhatsApp and Email buttons (`fees/family-pay.tsx`). Only for someone who holds Fees.
- Map and score: `docs/ux/nav` (README there): crawl, 51 jobs, clicks, one thing one page, first-time walkers, and a proposed arrangement tried on the map. It never runs on live.
- Proof: u290 (3), u146, u147, u148, u168, u169, u170, u185 (fees), u228, u231 green on a local copy.
- Not checked here: u185-assessment-diagnosis needs the worksheet library (CI has it).
- Next: if Nimish agrees to the arrangement, build it in the batches written on the score page; `walk_logins.py` gives Walk Coordinator no role, so the walk as coordinator sees "No class linked to you" on the made-up school.
