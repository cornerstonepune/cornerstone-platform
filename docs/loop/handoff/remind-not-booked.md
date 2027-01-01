# Notices can go to only the families who have not booked a month yet

Nimish, 1 Jan 2027: remind "whoever who has not booked yet", "directly on emails".

- Notices > Who it is for > Daycare has "<Month> not booked yet" beside "On <Month>'s list": a child whose daycare waits for the parent, or a club from last month not joined again.
- `audience.care_waits` with `audience.care`, read by `internal.message_audience`. The list is worked out again at approval, so a family that books in between is left out.
- Nothing is sent by this change. Email only when the words hold `{link}` (ADR 0300).

Screen: SO-notices.

Checked: `u337`, `u300`, `u257`, `u193`. Also adds the everyday job `notice-not-booked` to `docs/ux/nav`.

Blocked: nothing. No ADR: this branch may not add one; the decision is in the migration's head.
