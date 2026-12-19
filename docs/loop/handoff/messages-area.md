# Handoff: messages-area (19 Dec 2026)

- What: ADR 0265, console-by-role batch B5. One row of tabs Parents · Staff · Notices (`components/frame/messages-tabs.tsx`) on
  /children/parents, /work/chat (new layout) and /notices. /messages is a door to the first tab held (OPEN_TO_STAFF); the old 308 to
  /notices is gone. Parent questions: plain title, Who replies column ("You reply" / "Office replies" / …), search `?q=`, "You reply"
  tags `?who=me`, quiet-hours line from `tickets.school_hours` (`lib/school-hours.ts`), also on /parent/messages. Phone cards hide
  Level, Type, Waited, Class and Last message.
- Menu: the Messages rail line is the menu batch's (B1, lib/menu.ts). After it merges, add "/messages" to the tickets section's match.
  Until then the rail still says Parents and Work; /setup/families keeps ParentsTabs.
- Proof: tests/u265-messages-area.spec.ts (4); u162, u232, u233, u236, u257 follow the new words and tab row.
- Fail on main too, not touched here: u13 tests 5 (Work line, unreached work routes), u165-left-out, u187 test 1, u260-events test 1.
