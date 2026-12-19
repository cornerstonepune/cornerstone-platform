# ADR 0263: ticket types, owners and routing come from 18 months of parent notes

Status: accepted (Nimish, 19 Dec 2026: "help me understand what kind of issue types can we then have in our tickets";
"what kind of tickets should go where … I still don't see the map"; the map was posted in the thread and he OK'd the
plan/ branch: "yes go ahead")
Goal: none. Proved by packages/engine/tests/test_ticket_types_from_notes.py and apps/web/tests/u263-ticket-types.spec.ts
Screens: SO-class-desk (Setup › Tickets gains four read-only columns; no new screen)

## Context
ADR 0233 seeded seven draft types (absence, concern, grievance, admissions, transport, events, other) and said "the
conversation dump replaces the types". The dump came on 19 Dec 2026: the old parent-notes app's export, 5,446
conversations about 152 children, June 2025 to December 2026. Its findings (analysis doc
https://claude.ai/artifact/KgSHrYUaPdZawLAEnZuEUc):
- the type educators picked was "Other" for 36%;
- 33% of conversations marked Fee and 125 daycare bookings were never answered: they reached class educators, who
  can't act on them;
- concerns (injury, a fight, an unsettled child) are rare (under 5%) but long, and need a coordinator or the head.

## Decision
1. 18 types in 4 groups (Day to day; Fees and services; School life; Concerns), plus `concern` kept only for the
   parent console's concern form and `other`. Levels: absence, belongings, uniform, admissions, events, photos 1;
   pickup, health, food, fees, daycare, transport, academics, other 2; meeting, upset, peer, concern 3; injury at school
   and complaint about the school 4. The level rows themselves (deadlines, clocks) are unchanged.
2. `ticket_type.owner_role` and `escalate_roles` (null = the level's): fees → founders (Nimish 14 Dec: fees stay with
   the three founders); daycare, transport, uniform, admissions → ops (Lakshmi, Kartik); meeting, upset, peer, concern
   → coordinator, head told; injury, complaint → head, founders told. They hold while a ticket sits at its type's level
   or lower; a ticket reopened or raised above it follows the level's owner. Used by the escalation tick and
   `my_tickets.owner_role`.
3. `ticket_type.class_sees` (default true): false for fees, daycare, transport, uniform, admissions. Such a ticket is
   not in a class educator's queue and does not alert their phone; the desk readers and the type's `seen_by` see it.
   Its phone alerts go to the `seen_by` roles (fees: founders), the desk readers only when it names none.
4. `ticket_type.words`: regular expressions (Python, matched without case) that sort a parent's WhatsApp message
   (engine/desk/classify.py). The most serious matching level wins; at one level the type listed first. A first message
   opens at its words' type when more serious than the chat's label; a later message more serious than the ticket's type
   retypes it, and raises it when the level is higher ('typed', 'level_up'); the deadline is the new level's or the old
   one, the sooner, so a late ticket stays late. A retype alerts the new type's people; a reopened ticket is sorted by
   its new words too. `keeps_private` (fees only): its words win over any type the class sees, at the most serious level
   matched ("discuss the fee", "fee paid, third time, unacceptable" stay with the founders). A child's safety
   outranks it (`outranks_private`: injury, peer conflict): that type wins (head / coordinator, the class sees it) and
   the fee type's `seen_by` (founders) are alerted as well (alerts.tell_new). A number no family has stays `admissions`. Words are matched, never
   stored or logged. An injury counts as "at school" only when the words say school, daycare, class or sports and not
   "at home"; one at home is health today.
5. `internal.ticket_seed(tenant, bring default false)`: a new school gets the map; `bring` (this migration only) brought
   the one school's untouched seven types to it. A school's later edit is kept.

## Measured
On the 5,446 conversations' first parent message: 87% get a type (13% none, which keeps the chat's label or the default
level). Agreement with the educator's own type: Fee 92%, Leave 82% (absence or health), Pickup/Drop 76%, Medicine 76%,
Food 56%. Of the 1,938 marked Other, 78% now get a real type. Injury at school: 8, every one read by hand a real
school injury. Keyword rules, not a model: rows the school edits, and a model would need a prompt version and an eval.

## Consequences
- An educator who sorts a ticket as fees, daycare, transport, uniform or admissions hands it off: it leaves their queue.
- Desk readers (coordinator, head, founders) still see fee tickets; "fees with the founders only" holds for owners and
  alerts, not for desk reads.
- The parent WhatsApp menu, when built, should offer the 4 groups; the words pick the type inside a group.
