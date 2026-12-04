# Audit lane 3: the website and what each person can do

Read-only. Date 2026-12-04. Site: `apps/web`. Nothing was changed, committed or started.
How I judged: (a) read the route files and followed their imports to find which engine paths and database tables each page touches (script over the import graph, layout files excluded); (b) counted live rows with read-only `select count(*)` on the live project `cornerstone-cloud` (Supabase `ruznbyngtfjsaymuylhm`); (c) read the wireframe files and `design/approved.json`. I did not open the site in a browser, so "working" means "built, wired, and its tables hold real rows", not "I clicked it".

Live row counts used (4 Dec 2026): staff 9, classes 6, children 338, enrolment 73, plan_entry 423, period 41, session 1148, attendance 1809, capture (scans) 1071, flow_run 9267, item_result 13483, item 51635, sheet_instance 530, sheet_template 8266, skill 155, skill_level 614, learning_objective 3427, curriculum_proposal 12687, taxonomy_case 522, parent_note 42 (9 approved, 0 sent, 0 with a channel), report_item 885, activity_observation 22, material_item 421, **materials_line 0, expense 0, stock_move 0, staff_note 0, pii.educator_note 0**.
Active role grants: educator 5, subject_educator 7, coordinator 3, class_teacher 2, head 1, profile_approver 1. **Zero active grants of `ops` or `founder`.**

---

## 0. The ten worst things (worst first)

1. **Nothing reaches a parent, and nothing reaches a child.** The site has one door, a staff sign-in (`apps/web/proxy.ts:10-24`). There is no parent screen, no child screen, no parent sign-in. "Send" on a report only marks it sent: the engine says "Nothing is delivered: no message leaves the system" (`packages/engine/engine/api/routes/reports.py:69`; the site repeats it in `apps/web/app/(app)/children/reports/actions.ts:60`). Live: 42 parent notes, 9 approved, 0 sent, no channel stored. The only paths to a parent are an educator printing a PDF and handing it over. Class: **missing**.
2. **Money and Stock are built but unused, and no person can use their approval screens.** `expense` 0 rows, `stock_move` 0, `materials_line` 0. Money To approve / To pay and every Stock screen are gated on the `ops` and `founder` roles (`app/(app)/money/approve/page.tsx:15`, `money/pay/page.tsx:20`, `stock/gate.tsx:13-14`), and the live grant table holds none. Unless the engine reads those roles from somewhere I did not find, every person sees "not for you". Class: **built-not-used** (unverified: where the engine reads `ops`/`founder` from).
3. **The site bypasses its own rule that it talks to the engine.** `lib/engine.ts:1-8` says everything else is "a row it can read for itself". In practice 107 files import `lib/db`, 25 of them under `app/`, and the site writes to the database directly: `update item_result` + `insert read_correction` (`children/assessments/[key]/[roll]/mark-action.ts:24-28`, `actions.ts:169-173`), `update prescription` (`[key]/actions.ts:61`), `insert into approval` (`skill-sets/[code]/actions.ts:186`, `lib/queries-calibration.ts:78`), `update skill`, `update config` (`skill-sets/[code]/actions.ts:43,114,148,166`), `update ask` (`setup/curriculum/actions.ts:63`). Marking an answer is the school's core number; the project rule says "code computes every number" in the engine. Class: **inconsistent**.
4. **Only two roles exist in the site's head; the database has fifteen.** `lib/access.ts:22-25` returns "yes" for everything except moving a child and the blocks gallery. Every educator can open Staff-adjacent, Curriculum edit, Catalogue, the Question bank, Timetable rules and **/across (all classes)**. `PROJECT.md` §4 says /across, Timetable build, Timetable rules, Staff, Classes are coordinator-only. Class: **inconsistent** with the blueprint and with the database's `staff_sees` rule (below).
5. **26 of 56 "approved" wireframes are placeholders, and all 56 were approved after the code existed.** `design/wireframes/S7, S9, S11, S15-17, S23-27, S30, S31, S33, S34, S39-48, S56` say "No picture yet" (about 650 bytes each). 30 more are a 4-line wrapper that iframes `docs/frontend/wireframes/*.html`. `approved.json` has 56 entries all dated 2026-11-24 (`loop approve --all`). The approval gate protects nothing for those 26. Class: **inconsistent**.
6. **Two child pages and two question banks are both live.** `/growth/[id]` (S15, "frozen, to retire") is linked from 6 places including the class table, make, assessments and results (`across/class-panel.tsx:82`, `make/[section]/home-table.tsx:26,77`, `children/assessments/assessment-panel.tsx:123`, `[key]/copy-columns.tsx:64`, `[roll]/page.tsx:163`). Its two children, the parent report (S16) and the report card (S17), are reachable only through it. The replacement `/children/[class]/[roll]` (S14) is the other child page. `/library` (S27, "frozen") is still linked from Curriculum skills (`setup/curriculum/skills/page.tsx:82,122`). Class: **duplicated**.
7. **Educator notes, voice notes and observations are thinly used.** 22 observations, 0 educator notes, 0 staff feedback notes. The voice recorder is a component inside the lesson page only (`period/[id]/page.tsx:22`, `components/lesson-panel.tsx:16`); `app/(app)/voice/` has no page. Class: **half-built** (works, almost no data).
8. **The "who sees what" rule is in four different places.** Database `staff_sees` (via `lib/reach.ts`), `me.role === "coordinator"` string checks in 11 files, the engine's `/money/access` and `/stock/access`, and `namesMayShow()` for names. They do not agree: see section 5. Class: **inconsistent**.
9. **Dead and unused building blocks.** `components/ui/button.tsx`, `components/ui/tabs.tsx`, `components/subject-weeks.tsx`, `app/(app)/today/shrinking.tsx` have no importer. Six components are used only by the blocks gallery (`attention-strip`, `count-chip`, `drop-zone`, `heat-grid`, `page-image`, `spark`). The shared `components/form.tsx` (19 lines) is used by 2 files while 79 files write their own `<form>`. Class: **built-not-used / duplicated**.
10. **Raw-value leakage is small but real.** No raw hex or rgb anywhere in code (only `app/icon.svg`). But 41 arbitrary pixel values in class names (`[..px]`), nine different breakpoints (600, 699, 700, 701, 767, 768, 900), and about 150 raw `px` lengths in CSS (`components/blocks.css` 88, `timetable/build/build.css` 16, `time-view.css` 15, `timetable.css` 14, `money/rules/rules.css` 11). The rule in `CLAUDE.md` §4 says CI rejects arbitrary values; evidently it checks colours and not these. Class: **inconsistent**.

---

## 1. Every screen, one row each

Route file = `apps/web/app/(app)/<route>/page.tsx` unless stated. "Reads" = tables read directly by the page or its helpers / engine paths called. State key: **W** working with real data; **E** built, backing data empty; **T** thin (works, very little data); **F** frozen duplicate still live; **P** wireframe is a placeholder (also true of any row marked P regardless of state).

| ID | Name | Route file | Who (as built) | Reads / writes | State and how judged |
|---|---|---|---|---|---|
| S1 | Login | `app/login/page.tsx` | staff | `password_ask`, `password_link`, `config`; writes password_link, sign_in_failure (direct SQL, `lib/password-links.ts:53-91`) | W. 12 password links, 32 failed sign-ins exist |
| S2 | My day | `my-day/page.tsx` | all staff | session, plan_entry, ask, approval, child_*; engine `/timetable/lesson/*`, `/voice/class-notes` | W. timetable 423 entries |
| S3 | Period | `period/[id]/page.tsx` | all staff | period, plan_entry, activity_observation, staff_role_grant; engine `/timetable/lesson/edit`, `/voice/form`, `/k2/child-history` | W |
| S4 | Notes | `notes/page.tsx` | all staff | activity_observation, session; engine `/voice/notes/*`, `/voice/queue` | T. 22 observations |
| S5 | Note confirm | `notes/[id]/page.tsx` | educator | same | T |
| S6 | Timetable | `timetable/page.tsx` | all staff | fortnight, plan_entry, timetable_clash; engine `/timetable/time`, `/timetable/lessons/fill` | W |
| S7 | Timetable build | `timetable/build/page.tsx` | coordinator (writes), others read | timetable_rule; engine `/timetable/solve`, `/pattern/*`, `/publish` | W; P |
| S8 | Timetable rules | `timetable/rules/page.tsx` | coordinator | engine `/timetable/rules/read,change` | W (231 rules) |
| S9 | Delayed | `timetable/delayed/page.tsx` | all staff | plan_entry, session; `/voice/queue` | W; P |
| S10 | Materials by day | `timetable/materials/page.tsx` | all staff | activity; engine `/materials/line/*`, `/materials/list/swap` | **E**: materials_line 0 |
| S11 | Materials review | `educator/materials/review/page.tsx` | coordinator (blueprint); site lets all staff | `/materials/review/resolve,dismiss` | **E**; P |
| S12 | Children | `children/page.tsx` | all staff | child_now, child_skill_state, attendance, parent_note; `/voice/class-notes` | W |
| S13 | Class picture | `children/[class]/page.tsx` | all staff | same | W |
| S14 | Child | `children/[class]/[roll]/page.tsx` | all staff | same | W |
| S15 | Growth (old child) | `growth/[id]/page.tsx` | all staff | child_*, item_result; engine `/child/{id}/focus`, `/parent-report` | W, F; P |
| S16 | Parent report draft | `growth/[id]/parent/page.tsx` | educator | parent_note; engine `/child/{id}/parent-report`, `/approve`, `/edit` | T. 42 notes, 9 approved; P |
| S17 | Report card (print) | `growth/[id]/report/page.tsx` | educator | engine `/report/{id}` | T; P |
| S18 | Reports (lines) | `children/reports/page.tsx` | all staff; second approval is coordinator | report_item (885); engine `/reports/lines/*`, `/reports/send` | T. Send delivers nothing |
| S19 | Across | `across/page.tsx` | **all staff** (blueprint: coordinator) | capture, child_*, school_class; engine none | W, but unlinked from the menu (section 3) |
| S20 | Assessments | `children/assessments/page.tsx` | all staff | sheet_instance, capture, flow_run, item_result; `/papers/*`, `/read/*` | W |
| S21 | Assessment | `children/assessments/[key]/page.tsx` | all staff | same; `/week/approve`, `/assessment/name` | W |
| S22 | Check answers | `children/assessments/[key]/[roll]/page.tsx` | educator | item_result, read_correction, answer_*; `/capture/correct`, `/paper/*`; **direct SQL writes** | W |
| S23 | Make | `make/page.tsx` | educator | child_skill_state, sheet_instance; `/child/{id}/focus` | W; P |
| S24 | Make class | `make/[section]/page.tsx` | educator | same | W; P |
| S25 | Make week | `make/[section]/week/page.tsx` | educator | `/week/*/declaration` | W; P |
| S26 | Make custom | `make/custom/page.tsx` | educator | `/papers/make`, `/papers/plan` | W; P |
| S27 | Library (old bank) | `library/page.tsx` | all staff | item, skill_level; `/bank/*` | W, F; P |
| S28 | Question bank | `setup/question-bank/page.tsx` | all staff | item (51,635) | W |
| S29 | Question | `setup/question-bank/[key]/page.tsx` | all staff; correct/remove coordinator (`question-panel.tsx:29`) | `/bank/item/*/correct,remove` | W; P |
| S30 | Worksheet | `worksheets/[qr]/page.tsx` | all staff | sheet_instance, item; `/api/paper/*` | W; P |
| S31 | Worksheets taxonomy | `worksheets/taxonomy/page.tsx` | coordinator (blueprint); all staff | taxonomy_case 522 | W; P |
| S32 | Curriculum | `setup/curriculum/page.tsx` | all staff | learning_objective 3427, approval; `/curriculum/approve,edit/*` | W |
| S33 | Curriculum skills | `setup/curriculum/skills/page.tsx` | all staff | skill 155, skill_level 614 | W; P |
| S34 | Curriculum check | `setup/curriculum/check/page.tsx` | coordinator acts, others read | `/curriculum/confirm` | W (12,687 proposals); P |
| S35 | Objective | `setup/objectives/[code]/page.tsx` | all staff | learning_objective, activity | W |
| S36 | Activity | `setup/activities/[code]/page.tsx` | all staff | activity 3921; `/curriculum/edit/activity,page/*` | W |
| S37 | Skill | `setup/skills/[code]/page.tsx` | all staff | skill, child_skill_state; `/curriculum/level-words` | W |
| S38 | Skill set | `setup/skill-sets/[code]/page.tsx` | all staff; level approve | item, approval; `/skill/{code}/kind,sample`; **direct SQL writes** | W |
| S39 | Skill set edit | `skill-sets/[code]/edit/page.tsx` | coordinator (blueprint) | direct SQL (`skill-sets/[code]/actions.ts:43`) | W; P. Route sits outside `/setup` |
| S40 | Money: my claims | `money/page.tsx` | staff | engine only (`/money/claims/*`) | **E**: expense 0; P |
| S41 | Money: new | `money/new/page.tsx` | staff | `/money/claims/create,add_bill` | **E**; P |
| S42 | Money: approve | `money/approve/page.tsx` | ops, founder | `/money/approve,send_back` | **E**, and no `ops`/`founder` grant exists; P |
| S43 | Money: pay | `money/pay/page.tsx` | founder | `/money/pay` | **E**, same; P |
| S44 | Money: rules | `money/rules/page.tsx` | coordinator+ (site: all staff read) | `/money/rules/get,set` | **E**; P |
| S45 | Stock | `stock/page.tsx` | store keeper | `/stock/in,out,count,minimum,writeoff` | **E**: stock_move 0; P |
| S46 | Stock count | `stock/count/page.tsx` | store keeper | `/stock/count` | **E**; P |
| S47 | Stock buy | `stock/buy/page.tsx` | store keeper | school_class, config | **E**; P |
| S48 | Catalogue | `setup/catalogue/page.tsx` | coordinator | `/materials/items/*`, `/materials/words/*` | W (421 items); P |
| S49 | Setup | `setup/page.tsx` | coordinator | counts | W; P |
| S50 | Staff | `setup/staff/page.tsx` | coordinator (page checks `namesMayShow()`) | staff, staff_role_grant; `/staff/grants` | W |
| S51 | Classes | `setup/classes/page.tsx` | coordinator | school_class, enrolment, child | W |
| S52 | How it works | `setup/how-it-works/page.tsx` | all staff | `skill` only | W, but see section 7 |
| S53 | Blocks gallery | `setup/blocks/page.tsx` | coordinator | none (samples) | W; **not a screen a person uses** |
| S54 | Guide | `guide/page.tsx` | all staff | none (`design-system/help.json`) | W |
| S55 | Feedback | `feedback/page.tsx` | all staff | staff_note (0 rows), GitHub issue | **E**, never used; P |
| S56 | Refused | `refused/page.tsx` | all staff | academic_year, ask | W; P |

Routes built with **no wireframe** (not in S1-S56): 
- the 13 API routes under `app/api/` (checkers-sheet, children/peek, gold-sheet, paper, papers/print, question, scan-run, scan, search, see, test-hooks, timetable/[action], voice/[note], worksheet) are doors, not screens, but `api/search` is the site's search box (`components/frame/search-box.tsx`), which has no wireframe or listing in PROJECT.md §4;
- `app/(app)/money/bill/[id]/route.ts` (bill image);
- `app/(app)/educator/layout.tsx` (a second frame for `/educator/materials/review` only; `components/educator/area.tsx`, `school-tokens.css`). Class: **duplicated** (two ways to frame a page).

Not in §4 and not a wireframe: the person menu with Setup links, the "acting as educator" switch for coordinators (`lib/acting-as.ts`, `components/app-frame.tsx:56`), the peek sheet (`components/children/peek.tsx`).

---

## 2. What each person can do today

Staff list: 9 people. Roles live: educator 5, subject_educator 7, coordinator 3, class_teacher 2, head 1, profile_approver 1.

### Educator
Finish end to end today:
- See today's lessons, open a lesson, record what happened (S2, S3). Real data.
- Make home papers: declare the week, see the proposed skill per child, print (S25 -> S23 -> S24 -> `api/papers/print`). Real data.
- Scan, read, check answers, mark, sign off (S20 -> S21 -> S22). 1071 scans, 13,483 results.
- Look at a class and a child (S12-S14).
- Draft and approve the parent letter and print it (S16, S17). Ends on paper; nothing sent.
Stops half way:
- Report lines: educator approves, coordinator approves, "Send" marks only (S18).
- Voice notes: record on a lesson, confirm on /notes; 22 observations ever.
- Materials for the fortnight (S10): page works, 0 lines ever made.
No screen at all:
- Message a parent, see a parent's reply, take attendance (attendance has 1809 rows, but the only attendance reads on the site are inside child pages; I found no entry screen: **unverified**), enter a mark that is not from a paper, see a child's term-to-term progress as a single chart for a parent.

### Coordinator
Finish: build and publish the timetable (S7, S8), check machine-made curriculum (S34), approve skill levels (S38), staff and grants (S50), move a child (S51, grade-class panel), all of the educator's jobs through "acting as".
Half way: second approval then Send on reports (S18, nothing leaves); Money rules (S44, no money flows).
No screen: parent or family contact list, fees, admissions, a school-wide report to the founder, class-by-class sign-off of the term. /across (S19) exists but is not in the menu (section 3).

### Operations lead and founder
`ops` and `founder` roles exist in the `role` table (`role` has 15 codes) but have no active grant (query above). Money approve and pay (S42, S43) are drawn for them. **Zero claims, zero people able to open the screens.** No other screen is for them. No dashboard, no overview of the school, no money report (class: **missing**).

### Store keeper
Not a role in the table. The engine decides "who keeps a store" from `/stock/access` (`stock/gate.tsx:12`). 0 stock moves in the live database. S45-S47 are built; materials list (421 items) exists. The WhatsApp checklist is a link the person opens (`stock/buy/page.tsx:15`), not a send. Class: **built-not-used**.

### Parent
Nothing on the site. Everything the system produces for a parent (what exists, how it gets there):
| Output | Where made | How it reaches a parent |
|---|---|---|
| Parent letter (from the engine's `parent-report`) | S16, `growth/[id]/parent/letter.tsx` | Educator approves; printed or saved as PDF by the educator (`growth/[id]/report/print-button.tsx:8` calls `window.print()`) and handed over by hand |
| Report card | S17 | Same: print |
| Report lines (two approvals, consent on file) | S18 | "Send" marks it sent; **nothing is delivered** |
| Home paper (practice sheet) | S23-S26, `api/papers/print`, `api/see/[child]` | Educator prints a PDF; child carries it home |
| Home sheet answers | none | There is no way for a parent to see them |
Nothing is emailed, nothing is texted, nothing is posted. Class: **missing**.

### Child
Nothing on the site. The child gets a printed paper (above). There is no screen where a child reads feedback, sees their own skill map or does anything on a screen. Class: **missing**.

---

## 3. Navigation and structure

The menu is `lib/menu.ts`: seven bar entries (`BAR_KEYS` line 74): My day, Timetable, Children, Assessments, Curriculum, Money, Stock; plus a Setup group in the person's menu (`SETUP_LINKS` lines 79-86, six links). It is **organised by the educator's job and a few departments**, not by table. Mixed model in practice:
- By job: My day, Timetable, Children, Assessments.
- By department: Money, Stock.
- By table: Curriculum, and Setup (staff, classes, catalogue).
Stock is shown only to a person the engine says keeps a store (`sectionsFor`, `menu.ts:108`).

Each bar entry is one link; everything else is reached by tabs or links inside it. That puts big areas behind one door:
- **Assessments** claims `/make`, `/worksheets/CS`, `/setup/question-bank`, `/library`, `/worksheets/taxonomy` (`menu.ts:45`). The home-paper maker, the question bank and the worksheet library all sit under one label.
- **Curriculum** claims `/setup/skills`, `/skill-sets`, `/worksheets`, `/setup/activities`, `/setup/objectives` (`menu.ts:52`).
- **Children** claims `/growth` and `/across`.

Screens reachable only by typing an address or by a deep link from another page:
- `/across` (S19): in `match`, not a menu page. Only link in the code is one chip on Assessments (`children/assessments/page.tsx:211`) and links out of its own panel. Class: **unlinked**.
- `/library` (S27), `/worksheets/taxonomy` (S31): reached from Curriculum skills footer links only.
- `/educator/materials/review` (S11): one link from `timetable/materials/page.tsx:189`.
- `/setup/curriculum/check` (S34): one link from the curriculum page.
- `/timetable/delayed` (S9): linked from the timetable only.
- `/setup/blocks` (S53): intentionally hidden, coordinator only.
- `/growth/[id]/parent` and `/report` (S16, S17): only from `/growth/[id]` and `children/reports/report-panel.tsx:63`.
- `/make/[section]/week`: from its section page.
- `/skill-sets/[code]/edit` (S39): lives outside `/setup` yet is a setup screen; menu `match` carries `/skill-sets` so it lights Curriculum.

Dead links: I checked every literal `href`/`redirect` against the route list. None leads to a missing page. `/` redirects to `/my-day` (`next.config.ts:21`) and old addresses are redirected. Class: none.

Stale text: `lib/menu.ts` comments say "eight lines", "five tabs", "Setup lists its four pages" but the file has seven bar entries and six Setup links (`components/frame/top-nav.tsx` comment says "the same five"). Class: **inconsistent** (documentation).

---

## 4. Building blocks

Widely reused (importers): `components/link.tsx` 128, `status-chip` 89, `cards` 77, `app-frame` 56, `empty-state` 51, `detail-panel` 48, `parts` 46, `data-table` 45, `filter-bar` 31, `origin` 24. These are healthy.

Near-duplicates:
- **Tables.** `components/data-table.tsx` (45 users) vs hand-written `<table>` in 15 files: `worksheets/taxonomy/page.tsx`, `worksheets/[qr]/page.tsx`, `worksheets/[qr]/library-sheet.tsx`, `growth/[id]/answers.tsx`, `library/page.tsx`, `library/proposals.tsx`, `skill-sets/[code]/ways.tsx`, `children/assessments/make/parts.tsx`, `components/curriculum-counts.tsx`, `child-graph.tsx`, `colour-key.tsx`, `parts.tsx`, `children/class-matrix.tsx`, `topic-grid.tsx`. Also named table components that each do a table's job: `children/children-table.tsx`, `educator/materials-table.tsx`, `make/classes-table.tsx`, `make/[section]/home-table.tsx`, `reading/reader-table.tsx`, `reading/scans-table.tsx`, `setup/curriculum/appendix-tables.tsx`. Class: **duplicated**.
- **Forms.** `components/form.tsx` (19 lines, 2 importers) vs 79 files with a `<form>`. Named near-twins: `money/new/claim-form.tsx`, `money/arrived-form.tsx`, `stock/stock-form.tsx`, `stock/count/count-form.tsx`, `stock/stock-in-any.tsx`, `timetable/materials/add-item.tsx`, `setup/catalogue/category-form.tsx`, `skill-sets/[code]/sample-form.tsx`, `period/[id]/lesson-form.tsx`, `components/report-form.tsx`. Class: **duplicated**.
- **Pickers.** `components/item-picker.tsx` (223 lines; used by `money/arrived-form.tsx`, `stock/stock-in-any.tsx`, `timetable/materials/add-item.tsx`) is the materials picker. `components/lesson-picker.tsx` (297) + `lesson-panel.tsx` pick a lesson. Separate bespoke pickers: `voice/class-choice.tsx`, `children/assessments/[key]/level-select.tsx`, `make/skill-level.tsx`, `period/[id]/choose-activity.tsx`, `period/[id]/child-levels.tsx`, `setup/curriculum/order-line.tsx`, plus `<select>` in 30 files. Class: **duplicated**.
- **Two framing systems.** `components/app-frame.tsx` (56 users) and `educator/layout.tsx` + `components/educator/area.tsx` + its own `school-tokens.css` (used for one route).
- **Two tab rows for two areas**: `components/money-tabs.tsx`, `stock-tabs.tsx`, `timetable-rail.tsx`, and `components/ui/tabs.tsx` (unused).
- **Two child pages and two banks** (section 0, point 6).
- Components used by exactly one importer: 36 (list in my scratch, includes `children/by-topic`, `class-matrix`, `topic-grid` all feeding `class-views`).

Unused: `components/ui/button.tsx`, `components/ui/tabs.tsx`, `components/subject-weeks.tsx`, `app/(app)/today/shrinking.tsx`. Used only by the blocks gallery: `attention-strip`, `count-chip`, `drop-zone`, `heat-grid`, `page-image`, `spark`. Class: **built-not-used**.

Pages that bypass `lib/engine.ts` and read or write the database directly (via `lib/db.ts`): these are nearly all of them. 107 files import it, 25 under `app/`. Pages that call the engine and no database: only Money (`money/*`), plus API routes for images and PDFs. Direct writes listed in section 0, point 3. Also direct inserts for `staff_note` and `web_error` (`lib/feedback.ts:37`, `lib/web-errors.ts:8`), which are harmless logging. Class: **inconsistent**.

Raw colours and pixel values outside the tokens: no hex, rgb or hsl in code (only `app/icon.svg:3-5`). See section 0, point 10 for pixel and breakpoint leaks. Examples: `period/[id]/record.tsx:20` (`!min-h-14`, `min-[700px]`), `voice/record/recorder.tsx:84`, `money/claim-queue.tsx:37` (`max-[600px]`), `my-day/my-day-board.tsx:12` (`max-[900px]`), `setup/catalogue/teach-word.tsx:62` (`min-[701px]`), `stock/stock-form.tsx:95`, `setup/curriculum/to-approve/skill-panel.tsx:21` (`pb-[2px]`).

---

## 5. Roles and access on the site

How a page decides:
1. `proxy.ts:10-24` lets a request through if the cookie signature is good; nobody who is not staff can enter. Layout and every action then call `requireStaff()` (`lib/auth.ts:119`). Good.
2. A person's `role` is one string from `staff_list` (`lib/auth.ts:109`). The database has 15 roles with grants per class, subject, campus and child (`staff_role_grant`), but the session carries one word.
3. `lib/access.ts:22-25`: `mayUse` is "yes" for all except `move_child` and `blocks`. The file says so itself: "don't differentiate" (Nimish, 22 Oct 2026).
4. What children, papers and answers a person sees is decided by the database function `staff_sees` through `lib/reach.ts` (`seesClass`, `seesSheet`, `seesCapture`). This is the strong, correct place. Curriculum, bank and skills are open to every educator by design (`lib/reach.ts:12`).
5. Money and Stock ask the engine (`lib/money-access.ts:7`, `lib/stock-access`).
6. Names: `namesMayShow()` (`lib/queries-coordinator.ts:15`) reads `public.my_reach('staff')`.
7. A scatter of `me.role === "coordinator"` strings: `setup/skills/[code]/page.tsx:42`, `period/[id]/page.tsx:54`, `notes/page.tsx:43`, `children/page.tsx:55`, `timetable/materials/page.tsx:63`, `lib/children-reads.ts:164`, `setup/question-bank/question-panel.tsx:29`, `setup/curriculum/offers-asks.tsx:69`. `period/[id]/page.tsx:54` also accepts a role `admin` that is not in the `role` table.

Where the site shows more than the role should:
- **/across** shows every class's counts and struggling-children lists to any staff (`across/page.tsx:20` "Every member of staff opens it"), while `staff_sees` limits educators elsewhere. Blueprint: coordinator only. Class: **inconsistent**. Check: the child names in the class panel (`across/class-panel.tsx:82`) are read through the pii accessor; whether it hides names from an educator outside their class is **unverified**.
- **Timetable rules, Catalogue, Setup index, Curriculum skills, Question bank** are open to every educator to read; editing on some is coordinator-only (S34, S29, S39) and on others it is not checked on the page (S8 `timetable/rules/page.tsx:178` only calls `requireStaff`, S48 `setup/catalogue/page.tsx:42` only `requireStaff`). Actions may check again; I did not read every action. **Unverified**.
- **Direct database writes by server actions** (section 0, point 3) rely on the database to refuse a bad caller; the site does `deciding(...)`/`mustSee(...)` first (`mark-action.ts:19-20`), a good guard.
- The seven bar entries are drawn the same for everyone (`menu.ts` `sectionsFor`); only Stock is hidden. So an educator sees Money and Curriculum and gets "not for you" or read-only on the page. Class: **inconsistent**.
- Mismatch between the two permission worlds: the site thinks in `educator`/`coordinator`; the database holds `class_teacher`, `subject_educator`, `head`, `profile_approver` and others. `me.role` for a person whose only grant is `subject_educator` is what `staff_list` returns; I did not verify that mapping.

---

## 6. Folder shape

`apps/web` is **organised by layer, with the screens grouped by area under `app/(app)/`**. Not liftable as a block. One feature = route folder + shared components + lib + API route + engine route.
- **Money**: `app/(app)/money/*` (self-contained, 20 files) + `components/money-tabs.tsx` + `lib/money-access.ts`, `money-claims.ts`, `money-format.ts`, `money-queue.ts`, `money-rules.ts` + `app/(app)/money/bill/[id]/route.ts` + engine routes `/money/*` in `engine-routes.ts` + `components/item-picker.tsx` (borrowed from materials) + `stock/arrive` calls. Closest to a block; it still needs 8 files in two other folders. It borrows from Stock and Materials.
- **Timetable**: `app/(app)/timetable/**` (45 files, 3 sub-areas) + `app/api/timetable/[action]/route.ts` + `components/timetable-rail.tsx`, `fortnight-grid.tsx`, `period-row.tsx`, `lesson-panel.tsx`, `lesson-picker.tsx`/`.css` + `lib/timetable-*.ts` (8) + `lib/week.ts`, `lib/school-clock.ts` + the period screens in `app/(app)/period/[id]/` and the "delayed" and "materials" screens, which are also reached from My day and the educator folder. About 60 files in 5 places.
- **Parent report**: `app/(app)/growth/[id]/parent/*`, `growth/[id]/report/*`, `growth/actions.ts`, `children/reports/*`, `components/report-form.tsx` (actually the feedback form, misnamed), `lib/queries-reports.ts`, `lib/queries-report-rows.ts`. Spread across two route trees (`/growth` and `/children`).
- `lib/` is 159 flat files; `lib/educator/` is the only sub-folder. `app/(app)/` has stray root files (`topic-actions.ts`, `today/shrinking.tsx`) and directories with no page (`voice/`, `educator/`, `today/`).
- Test fixtures (`tests/inventory-*.ts`) make an inventory of screens per area, which is the closest thing to a feature map.

Class: **inconsistent** with "one feature = one liftable block".

---

## 7. Where the site disagrees with PROJECT.md §4 or the wireframes

| Where | Blueprint says | Site does | Class |
|---|---|---|---|
| S19 /across | coordinator | every staff member | inconsistent |
| S7, S8, S49-S51, S53 | coordinator | S7 and S50 check; S8 and S49 do not on the page | inconsistent |
| S42, S43 | ops leads, founders | no person holds these roles | built-not-used |
| S45-S47 | store keeper | no store keeper; 0 moves | built-not-used |
| S16 | "approved by an educator before a parent reads it" | no parent can read anything | missing |
| S18 | "nothing goes out unapproved" | nothing goes out at all | missing |
| S15, S27 | "frozen, to retire (#568)" | both live, linked from 6+ places each | duplicated |
| S39 | `/skill-sets/[code]/edit` | the only setup screen outside `/setup`, no wireframe picture | inconsistent |
| S52 How it works | "the twelve steps with live counts" | reads only the `skill` table; counts come from lib helpers not shown on the page (**unverified** whether they are live) | unverified |
| "Frontend code only after `loop approve`" | wireframe first | all 56 approved on one day after the code; 26 approved placeholders | inconsistent |
| Menu | design doc says one line per section | seven bar entries, comments say five/eight | inconsistent |
| `/api/search` and the search box, `person menu`, `acting as` | not in §4 | exist | built with no wireframe |
| The role model | educator and coordinator (§4 "Who") | database has 15 roles and a grant table (`supabase/migrations/20261225090000_people_and_enrolment.sql`) | inconsistent |
| `ARCHITECTURE`/`engine.ts` comment | site calls engine for compute | site writes marks, approvals, levels itself | inconsistent |

---

## What I could not verify
- I did not run the site or click any screen; "working" is by wiring plus live row counts.
- Where the engine reads `ops`/`founder` from (the `staff` row or the grant table). If it reads the `staff_list` role, Money approve/pay might work for someone.
- Whether educators can enter attendance anywhere.
- Whether each server action re-checks the role (I read only the pages and a sample of actions).
- Whether /across hides names outside an educator's classes.
- Whether S52 counts are live.
- Counts come from the live project `cornerstone-cloud`; I assumed that is production.
