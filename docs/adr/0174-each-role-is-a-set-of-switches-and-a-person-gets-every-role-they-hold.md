# 0174 — Each role is a set of switches, and a person gets everything their roles allow

Date: 2026-12-08
Status: PROPOSED (Nimish, 8 Dec 2026 06:20 UTC: "think about the roles and how we can easily navigate access/screens to
each role - from a simple setup interface ... a simple select/unselect of what a role can see/do and then a person can
have multiple roles". Decision card 06:26 UTC, first release: "Screens, records, people, log"). Drawing:
`design/wireframes/SO-roles.html`.
Goal: goals/so-roles-and-access.yaml
Narrows: ux9c-one-role (Nimish, 22 Oct 2026, "keep all the features available for both educators and coordinators"):
the seeded switches keep that true for every role that exists today; the school can now change it on a page instead of
in code. Builds on ADR 0171 item 3 (which groups of the menu a person sees), which it replaces with rows.

## Context
- The database already lets a person hold several roles (`staff_role_grant`) and already limits whose records each
  role reads: `role.access_group` (everything / own_classes) → `access_reach` (kind → all / own / none) → every policy
  through `my_reach` and `my_ids`.
- What a person may open is not stored anywhere: `mayUse` answers yes for everyone (ux9c); the menu guesses the
  groups from classes and the staff reach (ADR 0171); School setup is the coordinator's by `staff.role_code`.
- There is no office role. Karthik made an "educator" reads only his own classes, so Fees refuses him. Making him a
  coordinator would give him every child's papers, answers and notes.
- About ten other lists say who may *do* a thing (config `people.decides`, `money.rules`, `stock.access`,
  `curriculum.review_roles`, `educator.preview_roles`, `materials.*`, `k2.reads`, `voice.roles_that_record`,
  `educator.timetable_roles`; the grievance readers in `parent_request_reader`; `leave_decide`'s role list).

## Decision
1. **A role holds its rights**: `role.rights text[]`, codes of the config row `access.rights` (label, menu group,
   sensitive). First release: one right per menu line (My day, Register, Parent tickets, Timetable, Children,
   Assessments, Curriculum, Fees, Daycare and clubs, Receipts, Families, Leave, Claims, Stock) plus School setup and
   Roles and access. A column, not a table: rights are a short list per role, read whole (CP-27 table budget).
2. **A person gets every right of every role they hold today**: their staff row's role and each open grant
   (`public.my_rights()`). Never less: a second role only adds. Whose records counts grants only, as before: a main
   role with no grant gives screens, not records, and the page says so.
3. **Whose records a role reads** stays the database's: `role.reach jsonb` names a kind's reach for that role over its
   group's `access_reach` row; a role with no group reads only what its `reach` names. `my_reach` and `my_ids` read it
   (same signatures). On the page this is four rows of Whole school / Their classes / None. Which classes a class role
   covers stays on Staff and classes; this page never picks classes.
4. **The menu and the doors read the rights.** `lib/menu.ts` `sectionsFor` lists a line when the person holds its
   right (Stock still also needs a store, CP-82). Each page of the menu, and Roles and access itself, refuses a person
   without its right (the existing NotYours), on top of the database's reach. `mayUse` reads the rights for
   `setup`, `move_child` and `blocks` (the coordinator's today, given with `setup`).
5. **One door changes a role**: `role_save(role, label, rights, reach, reason)`, for a person holding `roles`.
   It refuses an unknown right or kind, a sensitive right turned on with no reason, and a change that would leave no
   active person able to open Roles and access. `role_add(label, copy_from, reason)` makes a school-wide role copied
   from another (never with `roles`). Both write a `change_log` row (table `role`) with before, after, who and why;
   that log is append-only already. A school-wide role is given or taken away from a person here (`role_give`,
   `role_end`, logged the same way); class roles, and a person's main role on the staff row, stay on Staff and classes.
   On review (8 Dec): nobody widens a role they hold or gives themselves a role (someone else must); Roles and access
   is given only to a school-wide role; "Their classes" only to a class role; the lock-out check counts only grants
   with no end date, under one lock per school.
8. **Owner** (Nimish, 8 Dec 2026 14:32 UTC: "yes to Owner"): a school-wide role held by the founders (Nimish and
   Aseem) with every right. An owner manages every role, the Owner role and roles they hold included, so the founders
   are never stuck behind the rule that nobody widens their own role. Only an owner changes, gives or ends the Owner
   role; it always keeps Roles and access. Every change is logged as any other. The role is made by the migration;
   holding it is a grant given on live after merge (`bin/engine staff grant <email> owner`), never written in a file.
6. **Seeded so nobody reads more than before** (whose records is unchanged for every existing role; the menu shows at most what it showed): the 'everything' group every line but Roles and access; class roles the
   Today and Teaching lines, Leave, Claims and Stock; other roles (profile approver) Leave and Claims; School setup and
   Roles and access the coordinator and co-founder. A role whose rights were ever saved is never reseeded. One new
   role, **Office**: Register, Children, Fees, Daycare and clubs, Receipts, Families, Leave, Claims; reach children,
   enrolment, consent and staff (fees and families ride on `staff`) all, every child's work none.
7. **Page**: School setup → Roles and access (`/setup/roles`), tabs Roles | People | Grid | Changes, as drawn. The
   triangle marks sensitive rights. Uptimo kit only (ADR 0153).

## Not in this release (each its own small PR, one rule at a time, with its test)
- The "can do" rights under a screen (record or reverse a payment, send fee reminders, decide leave, pay claims,
  read grievances, approve skills, ...): each config list above becomes a right and its code reads `my_rights()`.
  Until then the page shows only rights that are wired, never a switch that does nothing.
- Splitting the `staff` kind so families and fees are a kind of their own (the page's "Staff list, families and fees"
  row is one kind today).
- Retiring `staff.role_code` as a source of rights (it stays, read as one more held role).
- An Admissions role: admissions is its own app and database (cornerstone-admissions, its ADR 0009).

## Consequences
- Giving Karthik the Office role is a grant, not a code change; Fees opens for him and no child's work does.
- A wrong switch is one save away from being undone, and the log says who and why.
- The menu can no longer show a line a person cannot open, and a page can no longer be opened by typing its address
  without the right.
