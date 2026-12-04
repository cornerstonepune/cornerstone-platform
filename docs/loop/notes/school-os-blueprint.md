# The whole school on one system: blueprint

**Status:** ON HOLD 4 Dec 2026. Nimish was not convinced by its level of detail and asked for a full audit first: see `audit/0-gap-register.md`, which replaces §1. For §3: `workflows.json` already declares, per step, who does it, what it takes and gives, its files and screens, and all 23 hand-overs with a reason; it does not declare what starts a step. §2 stands as first written (label existing tables, new blocks get their own schema); the later idea of moving every table rested on a misread. Nothing here is built or decided.

## 1. What the live database looks like today (read 4 Dec 2026)

- 84 working tables, all in one drawer (`public`), plus 4 name tables in `pii`. 48 tables were already retired.
- 1 school, 2 campuses, 1 academic year, 6 classes, 9 staff, 338 children of whom 73 have an enrolment.
- Size: about 133,000 lines of code and 112,000 lines of tests.

**Sound, keep as is**
- The spine: 15 tables point at `child`, 18 at `staff`, 9 at `school_class`, every table at `tenant`.
- One `approval` table (8,319 rows), one `change_log` (21,043), one `flow_run` that records every workflow run (9,247), append-only `evidence_event`, names only in `pii`.

**Built but never used live** (0 rows): `expense`, `stock_move`, `materials_line`, `timetable_run`, `consent`.

**Gaps**
- No guardian or household. A parent exists only as 42 `parent_note` rows.
- The academic year is on 2 tables only. Moving children up a year has never been run.
- 265 children have no enrolment row. To check: old data, or a real hole.
- Nothing at all for: staff leave, staff attendance, pay, messages in or out, school calendar, RSVP, gate and bus scans, fees, suppliers, complaints.

**Possible duplication, to check before building**
- Four places hold a note: `parent_note`, `staff_note`, `pii.educator_note`, `activity_observation`.
- `child_state` and `child_skill_state`.

## 2. The drawers (how the tables are divided)

Every table belongs to exactly one drawer. A drawer may point at the spine and at itself, never at another drawer.

| Drawer | Holds | Today |
|---|---|---|
| **spine** | school, campus, year, calendar, child, staff, guardian, class, enrolment, roles | built, minus guardian and calendar |
| **learn** | subjects, topics, skills, objectives, activities | built |
| **assess** | question bank, papers, scans, evidence, skill picture, reports | built |
| **day** | timetable, periods, sessions, child attendance, cover | built, minus cover |
| **ops** | claims, stock, materials, purchases (fees if in scope) | built, not live |
| **people** | employment, leave, staff attendance, monthly pay inputs | new |
| **talk** | messages out and in, notices, RSVP, complaints, gate and bus scans | new |
| **sys** | approvals, change log, workflow runs, settings, prompts | built |
| **pii** | names, phones, addresses, bank details | built, widen |
| **lab** | experiments such as the tutor | new |

- Existing tables stay where they are and get a drawer label in `access_table`, which already has a row per table. Moving 84 working tables would risk the live system for no gain.
- New drawers (`people`, `talk`, `lab`) are real separate Postgres schemas from day one.
- A test fails the build if a table has no drawer or points across drawers. This is the same idea as `tests/test_layout.py` today.

## 3. How workflows talk (the orchestration)

A relay race where the baton is a row in the database. No workflow calls another. Each one finishes by writing a row; the next one starts because that row appeared.

Every workflow is declared in `workflows.json` (which exists) with the same six lines: what starts it, what it reads, its one owner, what it writes, what row it hands on, and which person approves.

The owner is code wherever the work is numbers or rules. It is a model with a seeded prompt only where the work is reading or writing words.

| Workflow | Starts when | Owner | Hands on |
|---|---|---|---|
| Bank, print, read, close | exists today | code + model reads handwriting | evidence, skill picture |
| Timetable and cover | leave approved | code | cover in My Day |
| Leave and staff attendance | educator asks | code | month's pay inputs |
| Pay inputs | month end | code | file for the payroll vendor |
| Claims and stock | exists, not live | code | pay list, reorder |
| Gate and bus | QR scanned | code | message to parent |
| Parent message in | WhatsApp arrives | model sorts: leave, complaint, RSVP, question | child leave, complaint, reply |
| Parent message out | notice, report or reminder ready | model drafts, person approves | sent message |
| Admissions to enrolment | seat confirmed | code | child, guardian, enrolment |
| Year rollover | once a year | code, coordinator approves | new enrolments |
| Lab (tutor) | child uses it | its own | proposed evidence, through the same door as a marked paper |

## 4. Repositories

- **One platform repository**: database, engine, staff website. The website's link to the engine is generated and checked on every change; splitting them breaks that check.
- **Satellite repositories** for anything with a different audience and its own pace: admissions, science resources, tutor lab. A satellite reads through the engine's published contract and writes only into `lab` or through one named door. It can be deleted without touching the platform.
- Size is held down by not building what a vendor does (payroll, payments, WhatsApp delivery), not by splitting repositories.

## 5. Bought, not built

- **Payroll**: the platform holds staff, leave and attendance and produces the month's pay inputs. The vendor computes salary, PF, ESI, professional tax, TDS, payslips and payout. Prices from the vendors' own pages on 4 Dec 2026, before GST, for 50 staff: Razorpay ₹6,499 a month; Zoho Payroll ₹2,500 (₹1,250 covers 25, then ₹50 each); greytHR ₹2,495. Zoho is free up to 10 staff.
- **WhatsApp**: Meta's Cloud API directly, reusing the admissions code.
- **Complaints inbox**: Chatwoot, only if complaints need more than a list with an owner.

## 6. Order

1. This page agreed, then ADR 0132 and PROJECT.md.
2. Spine finished: guardian, calendar, year rollover, drawer labels and the boundary test.
3. The hand-on row and the six-line workflow declaration.
4. Talk and gate, which retires Creo.
5. People: leave, attendance, cover, pay inputs.
6. Ops taken live; fees if in scope.

## 7. Nimish's decisions

1. Fees: in or out, and what keeps the books today.
2. Payroll vendor, and how many staff are on the payroll.
3. Creo's renewal date.
4. What pauses while this is built: the K1 pilot (M6) or Grades 1–4 (M7).

## Not verified

- Whether each payroll vendor accepts a monthly upload of leave and attendance. None of the three pricing pages says so. Zoho lists webhooks on its ₹5,000 plan; greytHR sells its API as an add-on.
- The duplication candidates in §1 were named from table names, not from reading their definitions.
- Licences of Chatwoot and the school ERPs used as references.
