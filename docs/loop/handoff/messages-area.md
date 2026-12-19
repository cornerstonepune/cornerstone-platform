# Handoff: messages-area (19 Dec 2026)

- What: ADR 0265, console-by-role batch B5. One row of tabs Parents · Staff · Notices (`components/frame/messages-tabs.tsx`) on
  /children/parents, /work/chat (new layout) and /notices. /messages answers 307 to /children/parents (was 308 to /notices). Parent questions: plain title, Who replies column ("You reply" / "Office replies" / …), search `?q=`, "You reply"
  tags `?who=me`, the hours line from `tickets.school_hours` (`lib/school-hours.ts`), staff only: nothing promised to parents until Nimish sets the hours
  (coordinator, 19 Dec: the value is the seed's default and no screen edits it). Phone cards hide
  Level, Type, Waited, Class and Last message.
- Menu: the Messages rail line is the menu batch's (B1, lib/menu.ts). After it merges, add "/messages" to the tickets section's match.
  Until then the rail still says Parents and Work; /setup/families keeps ParentsTabs.
- Proof: tests/u265-messages-area.spec.ts (4); u162, u232, u233, u236, u257 follow the new words and tab row.
- Fail on main too, not touched here: u13 tests 5 (Work line, unreached work routes), u165-left-out, u187 test 1, u260-events test 1.
- Review round (fresh subagent, 19 Dec): fixed "You reply" for granted roles and for chats seen through their type, tag counts over
  what the other filters leave, search/tags kept when a question closes, no /messages page (kept the u198 guard on Notices' actions).
  Plan-base moved to the second plan commit.
