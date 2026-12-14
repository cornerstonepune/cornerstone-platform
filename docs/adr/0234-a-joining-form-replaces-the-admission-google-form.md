# ADR 0234: a joining form replaces the admission Google Form

Status: proposed (built on the recommended option of Nimish's 14 Dec card "Care essentials + optional extras"; his choice and his OK to merge are pending)
Goal: none — a privacy rule proved by packages/engine/tests/test_joining_form.py and apps/web/tests/u229-joining-form.spec.ts
Ticket: #1600

## Context
Nimish, 14 Dec 2026: after admission the school sends a Google Form ("Cornerstone Admission Form Final", 85 questions)
and wants a console form instead whose answers become part of the child's profile. The console holds no allergy,
medicine, emergency contact or address today (`pii.child` has names, languages and birthday). The admissions portal
already sends name, birthday, grade, campus and the parents' phone and email at Admit (ADR 0055 handover).

## Decision
1. **Ask only what the school uses to care for the child.** Six parts, as config `joining_form.parts` (questions are
   data, not code): about the child, health and food, growing up (development and support), emergency contacts,
   family and home, and an optional "about your child". The Admit form forces the child's full name, birthday, grade, campus and one parent's mobile, so those are not asked
   again. It does not force emails or a second parent (live admissions, 14 Dec: 2 of 9 admitted leads had an email, none a
   second parent), so "Home and parents" asks both parents' names, mobiles and emails (kind `email`). It starts filled
   from what the console holds for the family's mother and father (by `parent.relation`). Saving it fills a missing
   email on that parent (matched by relation or mobile); it never overwrites an email, never changes a name or a phone
   (the WhatsApp sign-in key, which changes only behind the office's confirm) and never adds a parent (that gives
   sign-in, so the office adds them from the Care tab's answers). The child's home languages and the first two emergency
   contacts start filled the same way.
6. **Akanksha, 14 Dec: the qualitative questions stay, all optional.** "Tell us about your child" holds all nine of the
   Google Form's open questions about the child and the family, reworded plainly; none is needed to sign.
2. **One table in `pii`, append-only.** `pii.joining_form` holds an ask, each part's answers (a new save supersedes the
   old) and the parent's signature (name typed, after every needed part). Answers are checked against the questions
   (kind, options, length, phone, PIN, a "yes" needs its detail).
3. **Asked at Admit, sent by a person.** Admit records the ask; nothing goes out. The office presses Send or Remind on
   Families, which opens WhatsApp with the parent sign-in link. Parents see the form on their Home and fill it there.
4. **Who sees what.** Allergies, food, medicine, contacts and the child's details: staff with `children` (educators of
   that class, daycare, office, heads). Growing up: new right `child_health` (class educator, coordinators, special
   educator, head, founders, owners). Family and home: `families`. Every look is logged (`read_joining_form`).
5. **The Care tab** opens only when asked for, so opening a child page logs nothing.

## Rejected
- Copying all 85 questions as they were: the open questions stay but optional (item 6); the rest that admissions already holds is filled in, not asked again.
- Aadhaar: no UDISE (dropped 8 Dec), so no reason to hold it.
- Syncing the Google Form: answers would live in Google Drive, outside the access rules and the read log.
- Columns on `pii.child`: no history, no per-part access, no signature.
- Sending automatically at Admit: anything to parents is sent by a person.
