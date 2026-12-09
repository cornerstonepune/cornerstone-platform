# ADR 0198: every green merge that moves live forward goes live

Date: 2026-12-09. Status: accepted (coordinator for Nimish, 9 Dec 2026: "fix deploy starvation"). Amends ADR 0074 and CP-73.
Goal: none — a rule, proved by `packages/engine/tests/test_deploy.py` (the plan steps run with fakes).

## Context

`migrate live` pushed migrations, and `deploy engine` deployed, only for main's newest commit. A green commit main had moved
on from waited for the newer merge's run. On 9 Dec merges landed every few minutes; each run found main moved on again
before its CI finished, so nothing deployed from about 06:28 to 08:30 UTC and the curriculum engine waited on it.

## Decision

- `migrate live`: a green commit main has moved on from applies its own migrations when live is simply behind it, i.e. live
  holds no migration the commit lacks (then `db push` from it cannot refuse, and ci.yml already keeps migrations in merge
  order). If live already holds a newer merge's migration, it waits as before. A commit already released past is never
  pushed or released.
- `deploy engine`: deploys any green merge unless the server already runs a commit that contains it. The server never goes
  back; it no longer waits for main's newest.
- The `live database` status (what Vercel's Deployment Checks wait on) follows: a commit that pushed is released once the
  engine runs it or later.

## Consequences

Live moves forward with each green merge, at most one CI run behind. Two runs never act at once (both workflows keep their
concurrency groups). Not changed: Vercel's own choice of which ready deployment it promotes (not verified from here).
