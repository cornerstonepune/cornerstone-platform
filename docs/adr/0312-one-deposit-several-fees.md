# ADR 0312: One bank deposit can be several fees

Status: accepted (Nimish, 29 Dec 2026: "account for every single bank entry")
Goal: none, proved by packages/engine/tests/test_fee_tally.py and apps/web/tests/u312-one-deposit-several-fees.spec.ts

## Why
A bank line could be matched to one payment of the same amount. A parent who pays two families' fees, or two instalments recorded apart, in one transfer makes one
line and two payments, so neither could ever be matched: the line waited for ever and both payments read "not in the bank". ADR 0304 already lets the office say that
one transfer paid two families.

## Decision
- `fee_bank_match` holds many payments to a line. They go in together and must add up to the line, to the paisa; the database asks it, not the page.
- A payment is still matched once. A line that is matched takes no more.
- A match whose payment was reversed no longer counts. The line waits again for the rest, and takes the payment recorded in its place.
- "Find its payments" on a waiting line lists the payments no bank line holds, nearest day first. Those whose reference the bank's words name start ticked when they
  add up. A person always confirms: nothing matches several by itself.
- A line set aside as no fee can become a fee. The first word on it is kept and no longer counted. Only "Find its payments" can do
  this: a page left open, or the machine, never overrules the person who set it aside. If a founder has said what it was (ADR 0310), that is undone first,
  so the same money is never income twice.

## Not done
One payment that came in as two deposits stays the office's to record as two payments. A confirmed match is not undone by itself: its payment is reversed or corrected.
