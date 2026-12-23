# ADR 0295: A long row of tags is one dropdown, and a page says a thing once

Status: accepted (Nimish, 23 Dec 2026: "overwhelming ... quite a bit of text"; "do everything right to get this score to 100". The score is docs/ux/nav).
Amends ADR 0213 (UX batch B6: summaries are filter tags with counts).
Goal: none, proved by apps/web/tests/u77-staff-classes-setup.spec.ts and apps/web/tests/u240-observations.spec.ts
Screens: SO-child-four-tabs

## Context
The map counts, for each page, the things a person can press and the words they meet on the first screen. The pages people called overwhelming were the
ones over it: Families (29 things), Staff (34), Assessments (25), My day. Most of the count was not the work. It was a school's ten grades or nine roles
drawn as ten tags, a button that was already at the top of the page, and choices with one answer.

## Decision
1. **One of many is one control.** A set of grade, class or role tags with more than four choices is drawn as one dropdown, each choice with its count
   (`pick` on a FilterBar segment). Up to four stay tags, so an educator with two classes sees them both. The states a list is cut by (Late, To check,
   Publish) always stay tags: they say what needs doing.
2. **A choice with one answer is not drawn.** Assessments shows Class only where the grade has more than one, and only that grade's classes; Subject and
   Week wait behind More filters. The zero-count colour tags of Observations are left out. Daycare and clubs opens on the payments to check when there
   are any, else on the month's bookings: it used to open on an empty list.
3. **An action is on a page once.** Observations had Add observation under Add a note, both the same form; the page keeps Add a note.
4. **Back stays, Forward goes.** The browser has Forward; nobody walking the console pressed ours. Every page has one control fewer.
5. **A name says what is there.** Staff and classes is Staff, as the menu says. A person's second tab, Roles, held their sessions and notes: it is Their
   work. The timetable says "Press a lesson to move it", because nothing on it did.

## Rejected
- Thinning the tables, the week timetable or the question bank to reach the count: those rows and lessons are the content he asked to keep rich (10 Dec
  2026). They stay over the limit, and the score says so.
- Every filter behind one Filters button: one press more for the choice people make most.
