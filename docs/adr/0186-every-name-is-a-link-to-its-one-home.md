# 0186 — Every name is a link to its one home

Date: 2026-12-08
Goal: none — a rule of the kit, proved by `u186-entity-link.spec.ts` (the registry and the part) and, in the next ticket, a page-walking guard.
Status: ACCEPTED (Nimish, 8 Dec 2026, project thread: "all of the pages within the dashboard should, wherever it's possible, they should just redirect to pages ... all very cross-linked, easy to navigate. I don't know how you can do it at scale without like a lot of patchwork, like just do the rule or something like that")
Extends ADR 0153 (one design system) and ADR 0174 (rights).

## Context
A child, a family, a class or a member of staff is named on most screens, but whether the name opens anything is
decided page by page: some link (with hand-written addresses, three shapes for a family), most are plain text.
Two kinds have two pages each (a child: `/growth/<id>` and `/children/<class>/<roll>`; a family: `/fees/<id>` and
`/setup/families/<id>`); staff, receipts and tickets have no page, only a side panel (`?open=`, `?r=`, `?t=`).

## Decision
1. **One registry, `lib/entities.ts`**: for each kind of thing (child, family, class, staff, assessment, receipt,
   ticket), its homes in order, each with the right (ADR 0174) that opens it. `homeOf(kind, id, rights)` is the first
   home the viewer may open. A page never writes an entity's address by hand.
   - child `/growth/<id>` (children) · family `/fees/<id>` (fees), else `/setup/families/<id>` (families) ·
     class `/children/<id>` (children) · staff `/setup/staff?open=person:<id>` (setup) ·
     assessment `/children/assessments/<key>` (assessments) · receipt `/fees/receipts?r=<no>` (receipts) ·
     ticket `/children/parents?t=<id>` (tickets).
2. **One kit part, `EntityLink`**: every name of a thing is drawn by it. It links to the home when the viewer holds its
   right, and is plain text otherwise (an educator never gets a link to a fee account). Either way it carries
   `data-entity="<kind>"`. The rights come once per request from the app frame (`EntityRights`).
3. **The rule is checked, not remembered**: the next ticket adds a guard that walks every console page with the fake
   names of the test fixtures (tests/fake-names.ts) and fails on any of them drawn outside an `EntityLink`; then one
   sweep converts the existing pages, after the Fees, Families and Attendance work in flight lands.

## Consequences
- The link follows the viewer's rights, not each row's reach: a page that lists a child outside the viewer's classes
  is already a bug, and the child's page still refuses (`NotYours`).
- A child's second page (`/children/<class>/<roll>`) and a family's record page stay; they are reached from the home.
  Merging the two child pages is a separate decision for Nimish.
- Changing where a kind lives is one line in the registry.
