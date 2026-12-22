# The cues on My day, lessons, events, tasks and staff chat
**State:** `plan/visual-cues-day-1222`, 22 Dec 2026. Second group of ADR 0279 (Nimish: "Yes, use it everywhere", 22 Dec 04:30 UTC).
**Built:** the day page (lessons in their subject's colour, chips and one button a row, figures only when they ask for something, one line per class for a leader), Work (events, tasks, playbooks, duties, Ask), staff chat (faces, tiles, unread), and how a lesson went (coloured thumbs). New kit parts in `apps/web/components/cue.tsx`: `DosDonts`, `WeekDots`.
**Fixed on the way:** the chat page drew a menu inside a paragraph, which the browser had to repair on every load; a class chat now says the class's name, not its code.
**Specs:** u263 (Today) and u267 (On me: one table a group) follow the new markup; no check dropped.
**Left:** parent questions and messages, the parents' own pages, children, assessments, office, setup. One PR each.
**Known:** u263-ticket-types signs in as a person another spec makes, so it fails when run alone.
**Blocked:** none.
