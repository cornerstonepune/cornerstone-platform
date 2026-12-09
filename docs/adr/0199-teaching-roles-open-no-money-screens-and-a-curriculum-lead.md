# 0199 — Teaching roles open no money or family screen, and a Curriculum lead role

Date: 2026-12-09
Status: ACCEPTED (Nimish, 9 Dec 2026 11:55 IST, priority b: "the consoles for different stakeholders are properly defined
with access controls"; 07:07 IST: threads take their own recommended answers. Curriculum lead asked by the curriculum
engine thread, 9 Dec, for ADR 0195's per-subject editor.)
Goal: goals/so-every-page-checks-its-right.yaml
Builds on ADR 0174 (rights per role) and ADR 0198 (every page checks its right). Matrix: https://claude.ai/artifact/TB842BHmHxvGpmfJxZePVk

## Context
ADR 0174 seeded rights by access group: every role in the 'everything' group got Fees, Daycare and clubs, Receipts and
Families. Three of them are teaching roles: Mentor, Special educator or counsellor, Curriculum team. On 9 Dec nobody holds
any of them, so nobody loses a screen they use.

## Decision
1. Mentor, Special educator or counsellor and Curriculum team get the class roles' rights (My day, Attendance, Parent
   tickets, Timetable, Children, Assessments, Curriculum, Leave, Claims, Stock). They keep the 'everything' group: they
   read the whole school's children, not only a class's.
2. A new role, **Curriculum lead** (`curriculum_lead`, campus, 'everything' group): My day, Timetable, Children,
   Assessments, Curriculum, Leave, Claims, Stock. No money, family, notices or parent-ticket screen. It does not make
   anyone a signer: who signs a grade's map or countersigns lessons stays config `curriculum.signer.*` (ADR 0195).
3. A role the school saved on Roles and access (a `change_log` row) is never changed by a migration. A new school starts
   the same way (`internal.role_rights`).

## Consequences
- The matrix is the seeded truth; the school changes it on Roles and access, not in code.
- Editing per-subject prompts has no right of its own yet: it rides on Curriculum until the curriculum engine adds its page.
