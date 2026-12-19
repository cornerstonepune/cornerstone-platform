# 0265 — One Messages area: Parents, Staff and Notices as one row of tabs

Date: 2026-12-19. Status: accepted (Nimish OK'd the console-by-role map, batch B5, 19 Dec 2026; SO-* drawings are waived).
Goal: none — proved by apps/web/tests/u265-messages-area.spec.ts

## Why
The console-by-role map (Nimish, 19 Dec 2026): "talking is scattered: tickets and notices sit under Parents; chat is hidden under
Work". A list of families is not a conversation, and chat is talking, not planning. The council asked for plain words ("Parent
question", not "ticket"), ownership in every row ("You reply" or "Office replies", with the child), and quiet hours that protect
educators' evenings.

## Decision
1. **One row of tabs, Parents · Staff · Notices** (`components/frame/messages-tabs.tsx`, `data-messages-tabs`), drawn on
   /children/parents, /work/chat and /notices. A tab shows only to a person whose menu holds its page; one tab alone is no row,
   unless it is Parents (its count is what an educator looks for, ADR 0236). The Parents tab carries the waiting count.
   Addresses are unchanged (about 25 specs and every alert email link pin them). The menu's Messages line is the menu batch's
   (lib/menu.ts), folding the three sections into one line.
2. **/messages** answers 307 to /children/parents (next.config.ts), no longer 308 to /notices (ADR 0257 item 5). It is not a page:
   the menu's Messages line opens the first tab the person holds itself, and a page here would sit outside the rights guard that
   checks Notices' actions in app/(app)/messages/actions.ts.
3. **Parent questions** is the page's name (was "Parents' tickets"). Each row says who replies: "You reply" when the person holds
   it (an owner role they hold, by their staff role or a grant; their class with no owner role; a chat they see through its ticket's
   type, ADR 0238; no class yet and they read every class), else the owner in words ("Office replies", "Founders reply",
   "Coordinator replies", "Class educators reply"). Owner roles come from `my_tickets().owner_role` as it is (ADR 0263 changes
   what it returns; the cell follows).
4. **Search and "You reply".** A search box (`?q=`) keeps rows whose parent, child or last message holds the words. A second row
   of filter tags, "Everyone" / "You reply", narrows to the person's own; each row of tags counts the rows the other filters leave.
   Waiting / Answered / All stay as they were. Opening and closing a question keeps the search and the tags.
5. **Quiet hours in words, to staff only.** Parent questions says the hours reply deadlines count in (config
   `tickets.school_hours`, the ticket clock's own setting; `lib/school-hours.ts`). Nothing is said to parents yet: the value is the
   seed's default, no founder has set it and no screen edits it. A promise to parents waits for Nimish to set the hours.
6. **On a phone** a row is a card: who and child, who replies, when it is due; Level, Type, Waited and Class stay for the laptop.

## Not chosen
- Moving the pages under /messages/*: every spec, the alert emails and the service worker pin today's addresses.
- List-and-conversation side by side on a laptop: the open question stays a window over the page (Nimish 8 Dec: details open
  as a proper window with a close at the top). Revisit if he asks after the demo.
- Search on Staff and Notices: chat search is the staff-chat thread's (W2); Notices keeps its own table filters.
