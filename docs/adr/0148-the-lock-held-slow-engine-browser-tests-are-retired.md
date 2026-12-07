# 0148: The lock-held "slow engine" browser tests are retired

Date: 2026-12-07. Status: accepted (Nimish chose "Retire them" on 7 Dec).
Goal: none — this records why three browser tests left; the nightly run is the check.

## Context
Three tests in `u131-paper-apply-to-others.spec.ts` (2) and `u131-paper-remove-several.spec.ts` (1) made the engine "slow" by
holding a row lock on a copy, so the web's 30 s wait (`lib/engine.ts`) ran out and the page said "the change may still be made".
Since ADR 0131 (#977, 1 Dec) the engine takes advisory locks and gives up after 15 s (`w2_print/hold.py` WAIT), answering 409
with "in use". A lock can no longer hold the engine past the web's wait, so the three tests failed every night.

## Decision
The three tests are removed. The slow notice's words stay covered through its address: `?unsure=slow&what=others` (already in
apply-to-others) and a new `?unsure=slow&what=remove` test in remove-several. The "page could not load" screen (the database not
answering) is a different path, held by `s1-site-answers.spec.ts`, unchanged.

## Rejected
- Rebuilding them with a test hook that stalls a real engine call inside the web's wait: half a day and a change to `lib/engine.ts`
  for a path the engine's own 15 s cap now makes rare.
