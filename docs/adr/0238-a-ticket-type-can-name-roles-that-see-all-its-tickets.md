# ADR 0238: a ticket type can name roles that see all its tickets

Status: accepted (Nimish, 15 Dec 2026, asked whether the office, Lakshmi, should see Admissions tickets: "yes she should")
Goal: none — proved by packages/engine/tests/test_ticket_seen_by.py
Screens: SO-class-desk (waived SO drawing: no new screen; the same queue lists more rows for an ops holder)

## Context
A new number's message becomes an `admissions` ticket with no class (ADR 0236), seen only by the desk readers
(coordinator, head, founders). Lakshmi answers admissions but holds the `ops` role by a grant on live, which is not a desk
reader, so she saw none of them. Making ops a desk reader would show her every class's absences and grievances too.

## Decision
1. `ticket_type.seen_by text[]`: roles that, held by a grant today, see every ticket of that type, whatever its class, and
   change and answer it like its owner. The school's rule, so a row. Seeded: Admissions → `ops` (Lakshmi's role today;
   Kartik also holds ops, so he sees them too). Other types: none.
2. `internal.visible_tickets()` (the one rule for queue, story, changes, dashboard, bell) adds that clause.
   `ticket_push_targets` alerts the same people when such a ticket opens or reopens.
3. The website asks the engine for such a chat as `every`, only for the chats whose open ticket `my_tickets` lists and the person's classes
   don't hold (`byType`, lib/tickets.ts); answers and closes are signed "Name (office)". "Put in class" stays desk readers'.

## Consequences
One column with a default and three functions redefined; no table, no new function. The `tickets` right still gates it:
`office` (no one holds it on live) has no tickets right, so it was not seeded.
