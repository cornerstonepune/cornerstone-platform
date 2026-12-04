# 0138 — The scoreboard is the only source of "done", and seven other rules of the build

Date: 2026-12-04. Status: decided by Nimish (4 Dec 2026: "Yes, agreed" to the eight rules; earlier the same day "okay, we will go ahead with this" to one repo with three wings).
Goal: none yet. The goal list in `docs/loop/notes/goal-plan.md` is proposed, not agreed; PROJECT.md does not change with this ADR.

## Context
Nimish wants the platform rethought as one school system and will not start building until the way of building is clear. His reasons, in his
words: builds drift from the agreed document, context is lost, he is told "fixed" when it is not, the frontend takes immense effort and the
backend keeps breaking. On 4 Dec an audit told him a thing did not exist when it was agreed but not loaded; the nightly run had been red 14
nights while work carried on.

## Decision
The eight rules in `docs/loop/notes/build-rules.md`:
1. A scoreboard that runs every goal's check against live daily is the only source of "done". Three states: live, built but not live, not designed. It is built first.
2. Red stops new work, unless Nimish allows an exception in writing with a date.
3. Checks are written before the build by a different session; Nimish approves each as a plain-English sentence; a builder never changes a check.
4. One self-contained page per goal; few standing documents; a short handoff.
5. One repo for what the school builds, in three wings (Core, Learning, School) with walls the build enforces. No separate frontend repo. A separate repo only for an adapted outside product, an experiment, or something bought. Admissions stays apart.
6. Screens are proven on real data, on a phone and a laptop, after an approved wireframe.
7. One goal at a time until one has gone red to green without him chasing it.
8. Bad news first; every report ends with what was not checked; a zero or "missing" claim gets a second reader.

Also decided 4 Dec: the running side (parents, the day, gate and bus, staff, money) is planned and built before the curriculum chain; parents
get a separate WhatsApp number, set up first on a test number.

## Proposed, waiting for Nimish
- The harness is the existing loop plus six additions (build-rules.md, "The harness").
- The parent desk as its own copy of the original WhatsApp CRM in its own repo, not a second desk inside admissions.
- The goal list, its order and its starred targets.

## Consequences
- No development until the goal list and one page per goal are agreed.
- The scoreboard and the loop additions come before any feature the school can see.
