# ADR 0218: a website error says what kind it was, never what it says

Date: 2026-12-11 · Status: accepted (Nimish OK'd the live migration, 11 Dec 05:02 UTC)

Goal: goals/p2-live-is-watched.yaml

## Context
`web_error` (goals/p2-live-is-watched.yaml) keeps the page pattern, the kind and Next's digest only. The digest is found in Vercel's
log, which the console's Vercel project keeps for one hour. On 10 Dec live recorded 257 errors across 8 digests and none of them
could be read afterwards: the watcher could say *that* pages fail, not *why*.

## Decision
Three nullable columns, written by `lib/web-errors.ts` `describeError`:
- `name`: the error's class (`PostgresError`, `TypeError`), at most 80 characters.
- `code`: a database error's SQLSTATE when there is one (`57014` = cancelled by the 15 s statement cap, `40P01`, `53300`).
- `frame`: the first stack frame inside the website's own files (path:line:column), skipping `node_modules` and `node:`.

The message is still never stored: it can carry a child's or parent's name. Nothing is removed.

## Consequences
- The live watcher and `bin/prod-bar` can group errors by class and database code (a timeout wave vs a code bug) without Vercel.
- Minified frames in a production build name a chunk, not a source file; with the route pattern that is still enough to find it.
- Test: apps/web/tests/p2-website-errors.spec.ts proves the columns, the grant, and that the message is not kept.
