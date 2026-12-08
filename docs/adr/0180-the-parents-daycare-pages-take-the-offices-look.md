# 0180 — The parent's daycare pages take the office's look

Date: 2026-12-08
Goal: none yet — the SO-care scoreboard line is checked when the first parents book on live.
Status: ACCEPTED (Nimish, 2026-12-08: "the screens are too bland, have some tags/colours/icons … and dont make these as long stretching tables. go for all on daycare")
Builds on ADR 0179 (colour leads the row) and ADR 0153 (one design system). Changes no rule, word or number.

## Context
ADR 0179 gave the office's screens state colour, icons, week strips and narrow tables. The parent's daycare pages
(home, booking, clubs, pay) still read as plain text and a long column of time boxes: five days, each with two stacked
inputs and a link, before the fee shows.

## Decision
1. **A month is one row**: on the parent home, each child's daycare month reads Daycare chip, month, campus, hours, the
   fee and its state chip. The Fees block opens with `PaidSplit`. (No week strip on the home: its door returns no days,
   and a new door is a database change this ticket does not make.)
2. **The booking page opens with what stands**: a head card with the month's state chip, the `WeekStrip` of what is
   booked now and the fee; the week form puts each day on one line (from and to side by side). The closed month shows
   the same head card instead of a sentence.
3. **Clubs are rows, not stacked cards**: a club chip, a `WeekStrip` of its days, the age, the fee, the state and the
   action; a club the child is in is tinted (ADR 0179 item 1).
4. **Pay opens with `PaidSplit`.**
5. Kit parts and tokens only; the words, numbers and labels the tests read stay as they are. `WeekStrip` may name its
   strip with `said` (a club "Meets", a booking "Booked").

## Consequences
- No database or rule change; a pure front-end ticket.
- The DS-kit drawing still lacks the parts ADR 0179 added; that re-approval is the visual-pass thread's follow-up.
