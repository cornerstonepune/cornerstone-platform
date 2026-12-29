# ADR 0304: A transfer has its bank reference, and one reference is one transfer

Status: accepted (Nimish, 29 Dec 2026: "Are we very sure that we are able to record everything against a unique identifier? ... is the system watertight completely")
Amends ADR 0185 item 14, where one reference on two families was pointed out and never refused, and a transfer could be saved with none.
Goal: none, proved by apps/web/tests/u185-fee-payment-fix.spec.ts and u154-fee-upload.spec.ts

## Context
- The bank's reference (UTR) is the only thing that ties a payment here to a line of the bank statement. On 29 Dec, 1 of 27 live transfers had none and
  one reference stood on two families. On 9 Dec the same slip had put Rs 50,000 on two families.

## Decision
1. A bank transfer is not saved without its reference: on the payment form, in Fix, and in the payments file.
2. A transfer whose reference already stands on another family's payment is refused. The office may then say that one transfer paid both families, and it is
   saved. In the payments file that is the row's "Save anyway"; for a parent's claim it is a tick beside Accept.
3. In Fix, a new reference that is another family's is refused with no tick: reverse the payment and record it again. A reference left as it was passes.
4. Case and spaces at the ends do not count. A reversed payment does not hold its reference.
5. Cheque and cash numbers are not refused: cheque numbers repeat between banks. Payments still points out any two that match.

## Consequences
- The rule is asked by the office's own doors, not by a database constraint: one transfer may truly pay two families, and the two old rows stay as they are.
- Two people saving the same reference in the same second can both pass. The Payments list still points it out.
