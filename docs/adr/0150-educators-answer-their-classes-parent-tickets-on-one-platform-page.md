# 0150 — Educators answer their classes' parent tickets on one platform page

Date: 2026-12-07. Status: item 1 decided by Nimish (decision card, thread "Build the teachers' class tickets page",
7 Dec 11:01 UTC); items 2–7 are the drawing `design/wireframes/SO-class-desk.html` and its section E, approved by Nimish
("all screens are approved", 7 Dec 12:11 UTC; `loop approve SO-class-desk`, commit ab779ac). Builds on ADR 0147 items 4, 5, 9, 10, 15 and 17; settles its open line on "the child's educator".
Goal: none — the goal is the scoreboard line "A ticket, a grievance included, is seen by the child's educator, the
coordinator and the principal, and by no educator of another class" (slice `parent-desk`).

## Decided
1. **"The child's educator" is everyone who teaches the class today**: class educator, assistant, cover, specialist and
   subject educator, i.e. `my_ids('children', 'class')`, as `pii.my_ticket_classes()` already reads it. A PE specialist
   of K2 F sees K2 F's tickets, grievances included. No migration.

## Decided with the drawing's approval
2. **One page, `SO-class-desk`, at `/children/parents`** in the Children section, with one line on My day when a parent
   waits. Uptimo's desk grammar (Argus S28/S29) in the site's tokens: a takeaway sentence with a yardstick, count tiles
   that filter, the queue with the open ticket beside it.
3. **Three actions for an educator**: send to the parent, save a note for staff (a Chatwoot private note), answered and
   close (resolve in Chatwoot). The coordinator and head also "put in class" a chat with no class label. Assigning to a
   person, topics, templates and the full inbox stay in Chatwoot.
4. **The page reads and writes Chatwoot only through the engine** (`adapters/chatwoot.py` stays the one file that calls
   it). The website works out who may see what, as every page does: it reads `pii.my_ticket_classes()` for the signed-in
   member of staff, turns each class into its label (`class-<grade>-<section>`, as the router writes it) and passes the
   labels, or "every class", to the engine with the engine's key. The engine lists only chats carrying one of those
   labels (all chats of the school's inbox for "every class") and, before any read of one chat or any write to it,
   reads the chat's labels from Chatwoot and refuses (404, "not from your classes") when none is passed. No grant
   changes. The engine strips phone numbers from everything it returns (ADR 0147 item 15).
5. **Sending follows the desk's switch**: while `DESK_SEND` is not `on`, "Send" saves a note and says so (ADR 0147 item
   8). After 24 hours from the parent's last message, WhatsApp allows only a template: "Send" is greyed and the answer
   goes as a note for the office.
6. **Where and how much** (E1, E3, E4, E5): the page is `/children/parents` in the Children section (no new bar
   section); an educator only sends, notes and closes; "one school day" is the yardstick, kept as a seeded row
   (`desk.answer_within_hours`, 24), not a number in code; an answer's first line names its sender and class.
7. **The child's first name beside the parent** (E2): the engine's desk inbox turns the chat contact's phone into ten
   digits (ADR 0147 item 11) and asks one logged door, `pii.desk_children(tenant, phone, class ids)` (migration
   20270302090000, `app_engine` only), for the first names of the parent's active children who sit today in the chat's
   classes that the caller may see (the coordinator and head: the chat's classes, or any class for a chat with no class
   yet). Each child named is logged (`desk_child`, actor `desk inbox`). The website passes nothing new and never holds a
   phone; the engine resolves class labels to class ids from `school_class`. A sibling in another class is never named
   to an educator.

## Consequences
- Tickets: #1106 adapter (merged, PR 1109), #1108 inbox and routes (PR 1110), #1120 the child's name (item 7),
  #1122 the kit's ChatThread part, #1124 the page. Not testable against a real Chatwoot until it is installed (on `jprod`, Nimish's call).
