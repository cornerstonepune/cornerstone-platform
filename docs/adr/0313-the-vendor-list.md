# ADR 0313: Every bill names a vendor from one list

Status: accepted (Nimish, 29 Dec 2026: "Are we very sure that we are able to record everything against a unique identifier?")
Goal: none, proved by packages/engine/tests/test_finance_vendors.py and apps/web/tests/u313-vendors.spec.ts

## Why
A bill held its vendor as typed words. "Mseb" and "MSEB " were two vendors in the accountant's file, one bill could be entered under both, and a vendor's PAN and
GSTIN, which the accountant needs for TDS and GST, had no home.

## Decision
- `pii.finance_vendor`: a number for good (V7), the name, PAN, GSTIN, and what it is usually for. Founders only, like bills.
- **Nobody adds a vendor.** Its first bill does, typed, from an Excel or from a bank line: the database finds the name whatever its capitals and spaces, or makes it. The
  bill carries the name as the list has it.
- A GSTIN is checked by its own last character and must hold the vendor's PAN; two vendors cannot share one, which is how the same vendor under two names shows.
- Choosing a listed vendor in Add a bill fills in what it is usually for and the business that bears it.
- The list sits folded at the foot of Bills and rent, with what each billed this accounting year and the TDS kept back. It is no new page.

## Not done
Two names for one vendor are not joined: a wrong bill is cancelled and entered again. No TDS rate or limit is worked out; that is the accountant's word (ADR 0285).
