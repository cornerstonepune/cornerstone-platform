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
2. **/messages** is a page that sends the person to the first tab they hold (Parents, then Staff, then Notices; the Guide if
   none). It is open to every member of staff (lib/page-rights.ts OPEN_TO_STAFF): it shows nothing itself. The 308 to /notices
   (ADR 0257 item 5) is dropped.
3. **Parent questions** is the page's name (was "Parents' tickets"). Each row says who replies: "You reply" when the person holds
   it (their class with no owner role, or the owner role is theirs), else the owner in words ("Office replies", "Founders reply",
   "Coordinator replies", "Class educators reply"). Owner roles come from `my_tickets().owner_role` as it is (ADR 0263 changes
   what it returns; the cell follows).
4. **Search and "You reply".** A search box (`?q=`) keeps rows whose parent, child or last message holds the words. A second row
   of filter tags, "Everyone" / "You reply", narrows to the person's own. Waiting / Answered / All stay as they were.
5. **Quiet hours in words.** The school's hours (config `tickets.school_hours`, the ticket clock's own setting) are said on Parent
   questions ("Parents are told replies come in school hours: Monday to Friday, 8 am to 6 pm") and on the parent's Messages page
   ("We reply in school hours: …"). `lib/school-hours.ts` reads it; the default is the engine clock's.
6. **On a phone** a row is a card: who and child, who replies, when it is due; Level, Type, Waited and Class stay for the laptop.

## Not chosen
- Moving the pages under /messages/*: every spec, the alert emails and the service worker pin today's addresses.
- List-and-conversation side by side on a laptop: the open question stays a window over the page (Nimish 8 Dec: details open
  as a proper window with a close at the top). Revisit if he asks after the demo.
- Search on Staff and Notices: chat search is the staff-chat thread's (W2); Notices keeps its own table filters.
