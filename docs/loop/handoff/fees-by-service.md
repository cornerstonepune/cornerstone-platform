# Handoff: fees by service (ADR 0296)

- What: school fees, transport, daycare and clubs are separate everywhere (Fees list, family pages, parent Home and Fees, pay link,
  statement, reminders), and each of school fees / transport / daycare and clubs has its own receipt.
- Money: migration 20270614090000 remakes `fee_due_parts` with the service, adds `fee_payment.part_of`, `fee_payment_add` and
  `pii.parent_fee_accounts`. No stored payment or receipt is changed.
- One way to record a payment: `fee_payment_add`. Do not insert into `fee_payment` from the site.
- Later: drop `pii.parent_fee_years` (unread now); the parent's Statement keeps one running balance over all four.
