# Parents get fees and daycare only, for now

- Nimish, 28 Dec 2026: staff are not onboarded and nobody answers tickets, so parents see fees and daycare only. Ticketing, report cards "and all" are off for now.
- One switch, config `parent.pages_off`: a list of `messages`, `progress`, `timetable`. Read by `apps/web/lib/parent-pages.ts`. Migration 20270618090000 sets all three on live.
- Off means: the sign-in page does not promise it, no tab, no card or link on Home, the page's address leads Home, "Tell the school" files nothing (checked again in the action), no "Report a problem" on
  the daycare and clubs pages, and that line is left out of the office's daycare WhatsApp message (config `care.invite` itself is unchanged).
- Still on: Home, fees, pay, receipts, daycare, clubs, the onboarding form when the office asks for it, and notices the school itself posts.
- To bring a part back: take its word off the list in config. No deploy.
- Not changed: a parent's WhatsApp to the school's number still opens a ticket; "Ask for a new link" on an old sign-in link still files one for the office.
- Decision to be written as an ADR from a plan/ branch (this branch may not add one).
