# ADR 0236: what waits on a person shows in the menu and a bell; every waiting chat has a ticket

Status: accepted (Nimish, 15 Dec 2026: "the menu should show notifications against each pending number; else how will a teacher even
know a ticket has come.. we will to create a proper notofications system here")
Goal: none — proved by packages/engine/tests/test_tickets.py and apps/web/tests/u236-ticket-alerts.spec.ts
Screens: SO-class-desk (waived SO drawing: a count and a list in the existing frame)

## Context
Tickets (ADR 0233) went live with no sign outside the Tickets page: an educator learns of a parent's message only by opening it.
The queue also showed two old chats with no ticket (written before tickets existed, from numbers that are no family's), so their
level, type and owner were blank and their wait skewed the "oldest wait" figure; and the Waited chip ran into the From column.

## Decision
1. **What waits on me** = my open tickets (`public.my_tickets('open')`, so the same classes and roles the queue shows) with no reply
   yet. Its count shows on the Parents line of the menu, on the phone tab bar, on the Tickets tab, and on a bell at the right of the
   top bar. Red when any of it is late; otherwise the soft action colour. Counted once per page load, beside the menu's own counts
   (no polling); a live push to the phone is the next step (installable console + web push, its own ADR).
2. **The bell** lists the first 8, late first then due soonest (the function's own order), each opening its ticket
   (`/children/parents?t=<id>`), and a link to all tickets. Only a person holding the tickets right gets the bell.
3. **A number that is no family's opens an admissions ticket**: type `admissions`, class none, at the school's usual level
   (`tickets.default_level`, 2) when that is above the type's own (1): the number may be a parent on another phone, so it is
   never quieter than before. Classless tickets are seen by those who read every class (coordinator, head, founders). A known
   parent's message keeps its class label and an unsorted type. A real topic label on the chat still wins.
   The queue names its owner "Coordinator" (a ticket with no class and no owner role), not "Class educators".
4. **Adoption**: the engine's ticker, on start and then hourly, opens a ticket for every open Chatwoot chat whose last message is
   the parent's and that has no open ticket and no ticket closed since that message. The ticket opens at the message's own time,
   so its deadline and wait are true; its 'opened' line is written at the adoption, so the auto-close counts quiet days from
   then (an old enquiry is not closed the minute it is adopted). Chats are fetched from Chatwoot before the database
   transaction. Idempotent; under the ticker's advisory lock.
5. The Waited column is wide enough for "2 d 22 h" and never wraps.

## Rejected
- Polling the count every minute from every open tab: load on the Micro database for a number that changes a few times a day.
- Treating every unknown number as a parent with no class: admissions enquiries would sit with nobody.

## Limits
- The office role has no tickets right, so admissions tickets sit with coordinator, head and founders until Nimish decides
  whether the admissions office (Lakshmi) should see them.
- Adoption opens a new ticket even where a ticket closed shortly before the missed message (no reopen a level higher).
- Level 1 auto-closes after 3 quiet days; the Chatwoot chat stays open (closing it there is not this ticket's job).
- "Mentions" of staff do not exist yet; the bell holds tickets only.
