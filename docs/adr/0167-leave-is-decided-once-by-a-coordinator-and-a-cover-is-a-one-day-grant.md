# 0167 — Leave is decided once by a coordinator, and a cover is a one-day grant

Date: 2026-12-07
Status: PROPOSED (drawn unattended on 7 Dec night by the "next slices" thread at the coordinator's request; Nimish
approves by `loop approve SO-leave` and answers the open questions below).
Goal: none — the sentences proposed for `scoreboard.json` are in "Sentences" below; each goes in when Nimish agrees it.

## Context
goal-plan.md (4 Dec, wave 3, goal 7 "Staff leave, attendance, cover, pay file") targets "every leave has a cover for
each period before the day". Today leave is asked and agreed on WhatsApp; nobody can see, the evening before, which
class will be without its educator. The platform already holds who is class educator of which class
(`staff_role_grant`, role `class_teacher`), who leads which lesson (`session.led_by_staff_id`, where a timetable exists:
2 of 6 classes on 4 Dec) and a role `cover_educator` (scope: one class) that nothing grants yet.

## Decision
1. **A new table `leave_request`**: from, to, whole day or the first or second half of one day, a kind (sick, personal,
   family, training, other), a note. Status waiting → approved / declined / withdrawn, decided once.
2. **Who decides**: a coordinator, deputy coordinator, head or founder (by their own role or a grant in force), never the
   person asking. A decline says why, in words the person reads. Only the person asking withdraws, while it waits.
3. **A gap is one class on one day**, worked out (`leave_gaps`), never stored: the class an approved person is class
   educator of (school days, Monday to Friday), and any class whose timetabled lesson they lead that day (with the count
   of lessons). A class with no timetable shows only through its class educator.
4. **A cover is a `staff_role_grant`** of the existing role `cover_educator` for that class, valid that one day
   (`cover_name`). No new table; the cover educator reaches that class's children that day through the usual access
   rules. Only a person who decides leave names a cover (the door checks who asks, as `leave_decide` does: a cover
   grant opens a class's children, so the website's own check is not the only one). Refused for someone who is not
   active staff of the school, someone on approved leave that day, or a day that has gone. Changing a cover is a second grant
   (a grant is never edited, CP-27).
5. **No leave balance.** The school's leave rules (how many days, of which kind) are not written anywhere the platform
   can read; the page counts days taken, nothing more. Payroll is a later slice.
6. **One screen by role**, `/staff/leave` (drawing `SO-leave`): a person asks and sees their answers on a phone; a
   coordinator sees requests to decide, the gaps for the next days, and names cover, on a laptop.

## Open questions
1. Who besides coordinators decides (the Head only for coordinators' own leave?).
2. Do support staff (not educators) ask here too? They are `staff` rows; drawn for educators.
3. A half day leaves the whole class day as a gap (the timetable's periods are not split into halves yet). Good enough?
4. Should the cover educator see the cover on My Day (S2)? That changes an approved screen; not in this slice.
5. The school's leave rules, when they exist, for a balance.

## Sentences (proposed for scoreboard.json, slice `staff-leave`)
- A member of staff asks for leave from their phone with the dates, a whole or half day, and a reason.
- A coordinator approves or declines each request once; a decline says why; the person sees the answer.
- Every class left by approved leave shows as needing cover until a cover educator is named for that day.

## Why
One table and four functions; the cover reuses the grant and role that exist. Hidden tests
(`tests/holdout/test_leave_cover_hidden.py`, 7 red before, 7 green after) hold who decides, once-only, overlaps, half
days, the gaps from grants and lessons, and the one-day cover.
