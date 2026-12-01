# Handoff: the maker's counts index (PR 969, ADR 0130)

## State
- Migration 20270224090000: one partial index on `item`; the query is unchanged. Core budget +1 (231 to 232), stated beside the number.
- Reviewed on 2026-12-01: index sound; its test passes with it and fails without it. Nimish's go is given.

## Next step
- After the merge: the index is on live and used; marks compared before and after the engine release; one plain VACUUM of `item` outside class hours; pages per call measured.
- PR 965 must be renumbered after 20270224090000 if it merges later.

## Blocked

## Don't repeat
- Seconds on live swing 30x with a cold cache: compare pages read.
