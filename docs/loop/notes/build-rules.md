# Rules of the build

**Status:** the eight rules AGREED by Nimish 4 Dec 2026 (ADR 0140). The harness section below is PROPOSED. Nothing is built until he also agrees the goal list (`goal-plan.md`) and one page per goal.

## Why this page exists

Four things have gone wrong before, in his words:
1. We agree one document and build something else.
2. Context gets lost between sessions.
3. He is told "fixed", and weeks later it is not. On 4 Dec he was told a thing did not exist when it was agreed but not loaded.
4. The frontend takes immense effort and the backend keeps breaking. The nightly test run was red 14 nights in a row and work carried on.

One cause sits behind all four: the truth lived in words (a document, a chat, a claim). These rules move the truth into checks that run against the live system by themselves.

## Rule 1: The scoreboard is the only source of "done"

- One page shows every goal's check, run against the live system every day, with today's number and the target.
- Each line shows one of three states: **live**, **built but not live**, **not designed**. Never just "missing".
- Claude does not say "done", "fixed" or "works" about anything on the board. It points to the line. If a thing is not on the board, it is not claimed.
- The scoreboard is the first thing built, before any feature. On day one it shows today's real numbers, most of them bad.

## Rule 2: Red stops new work

- If any line that was green turns red, or the nightly run fails, no new work starts until it is green again.
- The only exception is Nimish saying, in writing, that a line may stay red, with a date.

## Rule 3: The check comes before the build, and from someone else

- A goal's checks are written before it is built, by a different session from the one that builds it.
- Each check is also written as one plain-English sentence. Nimish approves the sentences. A goal with an unapproved check does not start.
- A builder may never change a check to make it pass.
- Changing a goal or its check needs his yes and is recorded as a decision.

## Rule 4: One page per goal, and little else

- Each goal has one self-contained page: outcome, checks, what it may touch, what it must not, hand-overs, screens, his decisions.
- A session reads that page and the scoreboard. It does not rely on chat history or on what an earlier session said.
- Standing documents are kept to: the product map, the goal plan, the goal pages, the decisions, this page. Older notes are retired once their content is on a goal page. The handoff shrinks to: which goal, what is red, what is next.

## Rule 5: Walls inside one repo

- One repo for what the school builds, in three wings: **Core** (children, staff, classes, the task rail), **Learning** (curriculum, questions, papers, scans, marks, the child's picture), **School** (parents, the day, gate and bus, staff, money and stock).
- Learning and School may use Core. They never reach into each other.
- Each wing has its own folders, tables, screens and tests. A change in one wing runs that wing's tests. Deleting a block deletes its tests.
- The build fails if anything crosses a wall.
- A separate repo only for: another product we adapt (the WhatsApp CRM for parents), an experiment, or something bought. Admissions stays apart and untouched.

## Rule 6: Screens are proven on real data

- No screen is built before its wireframe is approved.
- The first screen of the running side is built to his full satisfaction. Every later screen is assembled from the same parts.
- A screen counts only after he has seen it working on real data, on a phone and on a laptop.

## Rule 7: Start with one goal

- One goal at a time until a goal has gone from red to green on the board without him chasing it.
- Only then do goals run side by side, and only when they touch different blocks.
- Where one goal hands work to another, the hand-over is written first and tested end to end after each goal passes.

## Rule 8: Honest reporting

- Bad news first. Every report ends with what was not checked.
- A count of zero or a "missing" claim is checked by a second reader before it reaches him.
- Anything Claude could not verify is listed as unverified, never rounded up to done.

## The harness (PROPOSED)

The harness is the loop this repo already runs on, plus six additions. No second harness.

What the loop already does, and stays:
- The coordinator plans and never writes product code; builders build one ticket each; a reviewer with a fresh context passes or fails it.
- Builders cannot see the hidden tests and may not edit any test.
- Three failed attempts, one rescue, then back to planning.
- No frontend before an approved wireframe; no raw colours or sizes.
- Hooks and CI enforce the above; nobody can switch them off.

What the loop does not do today, and must be added before goal 0:

| # | Gap today | Addition | Rule |
|---|---|---|---|
| 1 | "Done" is a merge and a tick the coordinator writes itself | The scoreboard: each goal's check as a query against live, run daily, shown on one page | 1 |
| 2 | The nightly run can be red and work carries on | A red board or red nightly blocks the start of any new ticket | 2 |
| 3 | The loop checks tickets (tests pass), not goals (the number moved on live) | A goal file per goal holding its checks; a goal closes only when the board is green on live | 1, 3 |
| 4 | Nimish approves wireframes only | His approval step also covers a goal's plain-English checks | 3 |
| 5 | Tests only ever grow; none may be deleted | Tests live in their wing; a wing's change runs that wing's tests; retiring a block retires its tests, by a recorded decision | 5 |
| 6 | The handoff has grown into a pile | The handoff is cut to: which goal, what is red, what is next | 4 |

Additions 2, 4 and 5 change the loop plugin itself, not only this repo. That is work to plan and prove like any other goal, and it comes before goal 0.

## Fewest tests that still protect (PROPOSED 4 Dec, his ask: bare minimum, critical tests only, by type of change)

| Type of change | What runs before merge |
|---|---|
| Notes, documents, wording | Nothing beyond the handoff check |
| A screen's layout or words | Type check, design-token check, one "the page opens" test. He looks at it on real data |
| A new feature slice | One test of the main path through the real database, plus one test per rule that must never break |
| A database change | It applies on a fresh database; the invariant tests pass |
| Engine maths (`assess/`) | Its own tests, kept thorough: they are fast and a wrong number reaches a child's picture |
| Every change | The wall check and the tests of the wing it touched, nothing else |

Never cut: privacy (names stay in `pii`), who may see what, money, append-only evidence, database changes, and the goal's check on live.

To stop hours lost on tight tests:
- Tests check what a person would see or a rule that must hold, never how the code is written inside.
- Hidden tests move from every ticket to the goal: the goal's checks are the hidden test.
- Two failures on the same test stops the builder. The planner then decides whether the code or the test is wrong, and may correct a wrong test with a recorded reason.
- The existing 110,000 lines of tests get a one-time prune, by decision, when the walls go in.

Merging (4 Dec, he asked for the loop to be changed to use `/ship`). Read in the loop plugin (his repo `loop`, 0.8.4, `skills/loop-run/SKILL.md` steps 3 to 5): today `loop finish` pushes, opens the pull request and waits for the checks; an Opus reviewer subagent passes or fails it; the coordinator merges. `/ship` can only be started by Nimish typing it and never merges, so the loop cannot call it. Two routes, his choice pending:
- **A, at the desk:** the loop stops when a ticket's tests pass; he types `/ship`; it opens, reviews, fixes and watches the pull request; he merges or asks for auto-merge.
- **B, unattended — CHOSEN by Nimish 4 Dec.** Done in the loop plugin 0.8.5 (loop repo pull request 9, merged): the reviewer keeps its fresh context and its PASS or FAIL, and now starts Claude's built-in `code-review` skill at the medium level before applying the loop's own rules. Built but not proven: no ticket has been reviewed with it yet, and this machine's installed plugin still has to pick up 0.8.5. Original wording of the route: the loop keeps `loop finish` and its merge; the Opus reviewer subagent is replaced by Claude's built-in `code-review` skill, which the coordinator may start itself.

Measured 4 Dec (last 200 runs): the `ci` check takes a median 8.8 minutes per pull request and failed 1 of 65; the `loop` rule check takes 8.3 minutes and failed 10 of 64; the nightly failed 4 of 4. Not measured: tokens and hours per ticket. `docs/loop/metrics.jsonl` holds 2 rows, so "most efficient" cannot be proven yet; the first goal must record attempts, minutes and tokens per ticket.

## What Nimish does

- Looks at the scoreboard.
- Approves the plain-English checks, the wireframes, and going live.
- Answers product questions.

Nothing else should need him. If it does, that is a fault in the harness, to be written down and fixed.

## What these rules cannot do

- The board only catches what a check covers. A missing check is a blind spot.
- Claude will still make mistakes. The board shows them the next day, not weeks later.
- The scoreboard and the walls come before anything the school can see. That costs time up front.

## Not yet decided

- Where the scoreboard lives (a page in the site, or a page outside it) and who else can see it.
- Whether the parent desk is its own copy of the CRM in its own repo (proposed) or a second desk inside admissions.
- Which old notes are retired, and when.
