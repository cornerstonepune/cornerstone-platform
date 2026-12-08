# Handoff: SO-roles plan (Roles and access)

Date: 2026-12-08. Plan: drawing, ADR 0174, one additive migration, hidden tests, the page's visible test.

## Done
- design/wireframes/SO-roles.html (one role; every role as a grid; people with several roles; a sensitive right asks
  why + changes log; phone). Screenshots sent to Nimish in the thread.
- supabase/migrations/20270309150000_roles_and_access.sql: role.rights, role.reach, office role, my_rights, role_save,
  role_add, my_reach/my_ids read role.reach. Seeds reproduce today's menu per role. config access.rights.
- packages/engine/tests/holdout/test_roles_access_hidden.py: 18 green on a fresh schema (local Postgres 16); red before
  (the functions and columns do not exist). table-budget +6 functions, rules.json, test_roles WEB_CALLS.
- apps/web/tests/u174-roles-and-access.spec.ts: the page, the menu from rights, the refusals (red until built).

## Done (build, branch t-so-roles)
- lib/rights.ts: `myRights()` (react cache; dev bypass = every code of config access.rights), `requireRight(code)`, `rightsVocabulary()`.
- lib/menu.ts `sectionsFor({rights, teaches, office, keepsStore})`: a line shows when its right is held AND the old job check still holds
  (Today/Teaching need a class, Office needs `my_reach('staff')='all'`, Stock needs a store), so no line is listed that its page refuses
  (tests u171-8 and u123-4 need this). AppFrame passes rights; School setup foot needs right `setup`.
- lib/access.ts `mayUse(me, what, rights?)`: setup / move_child / blocks read right `setup`; callers pass `await myRights()`.
- Pages refused with `<NotYours right />` (new prop: "Not yours to open"): my-day, children, children/parents, children/assessments, children/register,
  timetable, setup/curriculum, fees, fees/care, fees/receipts, setup/families, money, stock, staff/leave. Fees, care, families, receipts keep their
  namesMayShow check first (old words, existing tests).
- /setup/roles (app/(app)/setup/roles/): page.tsx (tabs are FilterBar segments), role-editor.tsx (switches, reach choices, menu preview, save bar,
  reason dialog), new-role.tsx, actions.ts (saveRole -> role_save, addRole -> role_add), data.ts, words.ts. "Roles and access" card on /setup.
- The switch is written in role-editor.tsx with tokens only (no switch part in the kit; the rail's Acting as is a menu line). Needs a kit part later.

## Next
- Register / Receipts / Leave have pages but no menu lines (tests/menu.ts lists none; u171 would fail): add them with their own ticket and test update.
- Sub-pages (e.g. /fees/[family], /money/approve, /stock/buy) are not gated by right yet, only the pages of the menu.
- Grid is read-only.
- "Can do" rights (config role lists) stay later PRs (ADR 0174).

## Unverified / failing outside the ticket
- u183-leave test 2 fails at `held[0].n` (cover_educator grant row for the day not found), u49-one-role "/" fails (coordinator sees /fees, /fees/care,
  /setup/families links the educator does not). Neither touches rights; not compared against a clean baseline (the baseline build did not type-check here).
- Not run: the whole suite (only u174, u171, u160, u123, u145, u167, u180, u182, u183, u26, u49, u73-coordinator, u120).

## Blocked
- Push of plan/so-roles waits on Nimish's OK (thread may push only its own branch).

## Done (follow-up: give and end a role)
- People: each row has "Open" -> panel (?tab=people&person=<id>, DetailPanel like fees/drawer): roles as chips, End (optional reason) on a grant-held
  school-wide role, main role marked "main role" with no End, class roles listed with their class and a link to Staff and classes, "Add a role"
  (reason box; the database says when it is needed), "What they get" (rights with the roles they come from). person.tsx, grants.tsx (client, shared).
- Roles tab: the role's holders use the same Grants control ("Add a person", End on each grant holder); class roles have none.
- Changes tab also lists staff_role_grant rows ("Given Office: <name>", "Ended Office: <name>", who, why).
- actions.ts giveRole / endRole -> role_give / role_end, right `roles` checked first, database words shown.
- Row name stays plain text (u174 test 6 needs the row's "Office" to match one element), so the link is a separate "Open" button.
- By hand (throwaway Playwright, deleted): as the e2e coordinator, Office without a reason is refused with the database's words; with a reason it is
  given, "What they get" lists Fees from Office; ended with a reason; Changes shows both lines.

## Done (review fixes)
- Main role vs records: People chips and the person panel say "main role · screens only" when the person holds no open grant of that role; the panel's four
  whose-records rows come from grants only (each granted role's reach over its group, widest wins, "None" otherwise). The role panel's "Who has it" marks
  main-role-only holders "screens only".
- Roles tab: "Their classes" offered only for access_group 'own_classes' roles. A role the signed-in person holds shows "You hold this role: someone else
  widens it"; switches that are off and wider reach choices are disabled (narrowing allowed). The signed-in person is not offered in "Add a person" and has no
  "Add a role" on their own panel. Database words still shown as before.
- Server actions: `mustHold(code)` (lib/rights.ts, built on `requireRight`, throws "Not yours to do.") at the top of every exported action of money/*, timetable/*,
  fees (+[family], bank, upload), fees/care, children/parents, children/assessments/*, children/register, setup/curriculum/*, setup/families/*, stock, staff/leave.
  setup/roles/actions.ts already checked 'roles' first in each action (returns the database's words), unchanged.
- Strip label "staff on the list". lib/rights.ts reads config access.rights for the school (tenant by TENANT_SLUG).

## Left ungated (listed)
- /setup itself (u73 needs an educator to open it). The 'setup' right controls the rail's School setup link and mayUse('setup' / 'move_child' / 'blocks').
- Other setup/* actions (staff, classes, catalogue, skills, activities), growth, skill-sets, library, make, notes, voice, period, educator/materials, children/reports,
  topic-actions: no right for them yet (not gated pages).
- my-day has no server action of its own.

## Owner (8 Dec 14:32 UTC, Nimish: "yes to Owner and the plan branch")
- Migration: role `owner` (everything group, every right). Owners may widen roles they hold, only owners change/give/end
  Owner, Owner always keeps `roles`. Hidden tests 18 green.
- After merge, on live (Nimish's step or with his OK): `bin/engine staff grant <nimish school email> owner --by ...` and
  the same for Aseem. Karthik → Office on live still waits for Nimish's OK.

## Merge (8 Dec 15:06 UTC, Nimish: "yes merge and get both live")
- Order: this plan PR 1241 (merge commit, so the build's Plan-base stays an ancestor of main), then build PR 1230.
