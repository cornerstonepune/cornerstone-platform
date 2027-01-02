# Money opens the family's page (3 Jan 2027)
- Nimish, 2 Jan, card "Build all, families first": a page that repeats a job goes once its job works on the new one. ADR 0337, after ADR 0336 (#1912).
- Gone: `fees/drawer.tsx`, `fees/[family]/page.tsx`, `fees/remind/page.tsx`, `fees/receipts/page.tsx`. Their addresses redirect (`next.config.ts`, `fees/receipts/route.ts`).
- `fees/windows.tsx`: PaymentWindow (`/fees?new=payment`), EmailWindow (`/fees?email=receipts&family=…`), ReceiptWindow (`/setup/families/<id>?receipt=<no>`).
- `fees/answers.ts` is the one list of what a fee action says; `feeHome` lets a form answer only on a family's page or Transport.
- `fees/[family]/` keeps `data.ts` (one family's account for a year), `actions.ts`, `confirm.tsx` and the WhatsApp route.
- `tests/family-page.ts` has the helpers every fee test uses: `feeYear`, `happened`, `openNow`, `payHere`, `messageAbout`.
- New everyday job: `family-pay-fix`. Marking a cheque cleared and opening an old receipt are not walked: the made-up school has neither.
- Left over in a used local database: `u49` on `/children/reports` and `u185-assessment-diagnosis` want a fresh one; not touched here.
- Next: Daycare, clubs, bus as one list; rates to School setup; the late fee's button.
