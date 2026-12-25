# ADR 0301: A notice can go to one month's daycare families only

Status: accepted (Nimish, 25 Dec 2026: "just send this to all the parents for daycare who are there in the daycare bit for now ... our teams are not prepared")
Amends ADR 0243 (who a message can be for).
Goal: none, proved by packages/engine/tests/test_parent_messages.py and apps/web/tests/u300-own-link-in-notices.spec.ts

## Context
Nimish wants the own-link email (ADR 0300) to reach daycare families first. Notices could be narrowed by grade, campus, class and overdue fees only.

## Decision
1. "Who it is for" gets a Daycare line: anyone, or the families on a month's list. It narrows email and WhatsApp, as class and fees do.
2. A child is on the list when their latest daycare booking for the month is booked or waits for the parent. Cancelled, and a club place alone, do not count.
3. A month nobody has, or a slip, reaches nobody. The list is read when the Owner approves, so a family that cancelled since is left out.
4. The notice's row and the approve step name the daycare families.

## Left open
- Families with only a club place: Nimish has not said whether they count.
