# Raise an invoice on the family's page (2 Jan 2027)
- Nimish, 2 Jan: "for any parent, the capability to raise an invoice ... should be there in like one simple place". ADR 0335, after ADR 0334 (#1910).
- Window: `setup/families/[id]/invoice-window.tsx`; its link `fees/invoice.ts` → `/fees/<family>/whatsapp?parent=&upto=&covers=` → engine `remind.family(upto, covers)`.
- Migration 20270701090000: `parent_pay_link.upto`, `covers`; `pii.office_invoice_link` (makes an invoice's link through `pii.office_pay_link`, unchanged), `pii.parent_pay` takes them (old calls keep working); `pii.pay_link_asks`; `fee_add_charge` type `other`. Columns and functions only, no stored row changed.
- New message template `fee_invoice.whatsapp` (seeded once; the engine has the seeded words until the row is there).
- Everyday job added: family-ahead.
- Checked locally: u334, u226, the fee message tests, the jobs walk.
- Next: the Families list points here, then the Fees window, full account and Remind go.
