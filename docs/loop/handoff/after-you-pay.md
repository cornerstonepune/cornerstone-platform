# After paying, a parent is told plainly to send the screenshot

- Nimish, 28 Dec 2026: the steps after paying must be explicit in the daycare email and in the portal, and simple.
- The form already existed as "After you pay" on `/parent/pay` and the pay link. No second place was added.
- Now: "How to pay" ends its UPI part with "I have paid, send the screenshot", which goes to the form; on a phone the form comes straight after "How to pay"
  (it was below the list of dues); the form opens with three steps and says the school may not know until it is sent; a payment already sent is named, so nobody sends it twice.
- No promise of when the receipt comes: the office has not agreed a time.
- Files: `apps/web/app/parent/pay/{pay-cards,claim-form}.tsx`; check: `u165-care-pay.spec.ts` test 2.
- Unverified: a real parent on live.
