# The whole school system as goals

**Status:** PROPOSED 4 Dec 2026. Nothing here is agreed or being built. No development starts until Nimish has agreed the product map, this goal list, and one detailed page per goal.

Pairs with `whole-product.html` (what the product is) and `audit/0-gap-register.md` (what exists today; every "today" number below comes from it or from the tool runs of 4 Dec).

## 1. What a goal is

A goal is one outcome with a check that answers yes or no. The loop keeps working until the check says yes. A goal is not "build the parent desk"; it is "72 of 72 children have a parent the system can message, and a report reached each one".

Every goal is written in the same seven lines:

| Line | Meaning |
|---|---|
| Outcome | One sentence a non-technical person can verify |
| Check | A query, command or count that returns yes or no. Today's number and the target |
| Touches | The blocks and workflows it may change |
| Must not touch | Everything else. Enforced by the gates from goal 1 |
| Needs first | The goals that must be done before it starts |
| Nimish's gates | What only he approves: wireframes, going live |
| Stop rule | Three failed attempts, one rescue, then it comes back to planning |

## 2. How the orchestrator keeps goals together

- Two goals run at the same time only when their "Touches" lists do not overlap.
- Where one goal hands work to another, the hand-over is written first as a contract (the row one side writes and the other side reads). Both goals are checked against the contract, not against each other.
- After any goal passes, the orchestrator runs one end-to-end scenario per hand-over that the goal takes part in. A goal that passes alone but breaks a hand-over is not done.
- A goal is done when it is live and its check passes on the live system, not when code is merged.

## 3. The goals

**Order changed 4 Dec (Nimish):** the school's running side first (parents, the CRM, the day, gate and bus, staff, money), after the backend foundations. Everything on the curriculum chain comes last. Goals are renumbered in the new order.

Targets marked * are my proposals for Nimish to set.

### Wave 0: foundations (before any feature)

| # | Goal | Check: today → target |
|---|---|---|
| first | The scoreboard (see `build-rules.md`) | One page shows every goal's check, run against live every day: no → yes. Each line shows live / built but not live / not designed |
| 0 | Safe ground | Repository private: no → yes. Nightly full run green: 0 of last 14 nights → 7 in a row*. A restore from a real Supabase backup proven: no → yes. PyMuPDF licence decided in an ADR: no → yes |
| 1 | Gates between blocks | Engine files that reach into another workflow: 19 → 0, or each through a named door. Site import loops: 6 → 0. A new crossing fails the build: no → yes. Tests live with their block and are deleted with it: rule written and enforced |

### Wave 1: the spine of the running side

| # | Goal | Check: today → target |
|---|---|---|
| 2 | One task rail | One task list exists. Each declared hand-over on the running side puts a task on it in a test. My Day shows a person's tasks from that list only |

### Wave 2: parents, the day, money

| # | Goal | Check: today → target |
|---|---|---|
| 3 | Parents, on the admissions WhatsApp CRM | Children with a parent record and a checked number: 0 of 72 → 72. Consent recorded: 0 → 72. One notice delivered to every parent: 0 → 72. Incoming test messages matched to the right child: → 95%*. Detail: `goals/3-parents.md` |
| 4 | The day | Classes with a timetable: 2 of 6 → 6. Register taken for 72 of 72 children on 10 school days in a row* (today: 19 children, stopped 6 Nov) |
| 5 | Money and stock live | The approving roles held by named people: 0 → set. Ten real claims* filed, approved and paid end to end. One stock count that matches the shelf |

Goals 3, 4 and 5 each need goal 2. They touch different blocks and can run together.

### Wave 3: replacing what is outside today

| # | Goal | Check: today → target |
|---|---|---|
| 6 | Gate and bus | Parent told within 60 seconds* of a scan. Ten school days* matching Creo's record child for child. Then Creo switched off |
| 7 | Staff leave, attendance, cover, pay file | Every leave has a cover for each period before the day. One real month's file accepted by the payroll vendor and equal to a hand count, day for day |

Goal 6 needs 3 and 4. Goal 7 needs 2 and 4.

### Wave 4: the year and the top

| # | Goal | Check: today → target |
|---|---|---|
| 8 | The year | A confirmed admission appears on the roll with parents, with no retyping. A rehearsal of moving up a year on a copy: 72 of 72 placed, none lost |
| 9 | The head's page (running side) | Every number on it traces to a row; opens in under 2 seconds* |

### Wave 5: the curriculum chain (last)

| # | Goal | Check: today → target |
|---|---|---|
| 10 | One curriculum chain | Grades 1–4 outcomes carrying a topic: 0 → all 2,037. Question skills joined to the one skill list: 46 of 155 → 155. Grades 1–4 activities tied to a skill: 0 of 1,312 → 1,248*. "How of teaching" decided and recorded |
| 11 | Educator's marks reach the picture, and the report reaches the parent | K1 children with evidence from an educator's mark: 0 of 21 → 21, over 10 school days*. Timetable sessions that name a subject: 0 of 583 → all. A learning report delivered to every parent: 0 → 72 |
| 12 | Lab door | An experiment adds proposed evidence through one door; switching it off leaves every other check green |

### What moving the curriculum to the end costs

- Parents get notices, attendance and gate messages first. The learning report to parents waits for wave 5 (42 drafts exist today, none sent).
- The timetable in goal 4 places periods and people. Tying each period to a curriculum subject waits for wave 5.
- My Day shows the running side's tasks first; teaching tasks join in wave 5.
- The assessment loop that is live today (bank, papers, scans, marks) keeps running as it is. Nothing new is added to it until wave 5.

## 4. Before any goal starts

1. The product map redrawn with his corrections (admissions CRM as the parent desk, the task rail at the centre) and agreed.
2. This goal list agreed: the goals, their order, and every starred target.
3. One page per goal: tables, workflows, screens, the contract for each hand-over, the exact check.
4. An ADR and the milestones in PROJECT.md rewritten to match.

Only after step 4 does the loop start goal 0.

## 5. Not known yet

- Whether the admissions CRM can serve parents and admissions from one installation; its code has not been read, only its README.
- Whether the payroll vendors accept a monthly upload.
- What is actually used today, block by block (row counts and page visits). That decides what to park before goal 1.
- Unused site files: the tool for it did not run.
