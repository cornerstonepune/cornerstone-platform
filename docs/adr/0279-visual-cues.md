# 0279 · A screen is read by its cues first: colour, drawing, urgency, action

Date: 2026-12-22 · Status: accepted (Nimish, 22 Dec 2026: "a teacher's app … should be full of visual cues, icons, tabs, colors, rightly used"; he chose "Yes, use it everywhere" on seeing My jobs, an event and 1:1s redrawn)
Goal: none — proved by the before and after pictures he approved and by the walk of every page as each role

## Why
The kit carried parents' tickets, services and jobs by a grey icon and a word, "never by a new colour", so the newest screens were
grey lists explained by sentences. A teacher on a phone scans; they do not read.

## Decision
1. Four signals, one job each. The **tile's colour** is the part of school life (six areas: teach, care, papers, parents, events,
   run). The **tile's drawing** is the exact thing. **Red, amber and green** are urgency only, on a chip with its word. The **button's
   colour** is what a press does. `components/cue.tsx` holds the map; a page passes a name and draws nothing.
2. A person is a face and a name (`Who`), a day is a calendar leaf (`DayTile`), progress is a mark or a bar (`WorkMark`, `WorkBar`), a
   learning is a coloured note (`Note`).
3. Words that explain the screen are cut. A thing's page opens with a `Band` of chips where a purpose line would repeat them.
4. A form that adds something opens from one button; the list is what the page shows first.
5. The six areas borrow colours the tokens already hold; no token is added. A chip for a ticket or service stays neutral.
6. It applies to every screen and role, parents included, group by group.

## Not chosen
A colour for each ticket type: more hues than the eye tells apart. Tinting whole rows: refused in ADR 0185.

## Changes
ADR 0153's line that a ticket is carried "never by a new colour" now covers its chip only. Choosing many rows at once in a cue list is
on a laptop; on a phone a row is opened.
