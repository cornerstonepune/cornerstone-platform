# 0170 — A club place is charged month by month through one rule

Date: 2026-12-07
Goal: none yet — the scoreboard line is added with the SO-care slice (a parent joins or stops a club month to month).
Status: PROPOSED (orchestrator, ticket #1138 seed; the fees themselves are Nimish's, ADR 0159 items 12-13)
Builds on ADR 0157 (clubs, `club_place`) and ADR 0159 (club fees Rs 1,500 / Chess Rs 1,800 as `club.monthly_fee`; a club
hour inside a daycare day is not daycare; the booking window). Changes neither.

## Context
SO-care frame 7 (approved 2026-12-07) has a parent join or stop a club for a child month to month; "joining after the
25th starts the month after next". ADR 0159 settled the fees (item 12: the odd Rs 750 / 1,650 / 3,300 were a club and
daycare hours charged together) and that a club hour is never daycare (item 13). How a place becomes money was open.

## Decision
1. **One money rule**, `club_charge(tenant, month, place, actor)`: a place open in a month is charged the club's
   `monthly_fee` as the row holds it when charged, once (a place with a live line for that month is skipped), as one
   `fee_charge` line (`service = 'after_school'`, `club_place_id`, `service_month`) in the fee plan covering the month,
   due on that month's booking-window close (the 25th of the month before). No fee in code; a club at Rs 0 is not
   charged. A later fee change applies to months not yet charged.
2. **Join and stop**, `club_place_set(tenant, child, club, month, join, actor, office)`, the one door the parent's page,
   the office and the engine share. Joining charges the first month at once; joining a club the child is already in
   is the same place and no new charge. A child under the club's minimum age (whole months on the day before the 1st,
   as daycare reads age) or a club full that month is refused. Stopping names the first month without the club: months
   charged before it stay; a line for that month or later is reversed. A place is stopped after its first month.
3. **Later months** are charged by `club_charge(tenant, <month>, null, actor)` once the month's window opens (the 1st
   of the month before), so the line is there to pay by the 25th. The scheduled run (n8n trigger -> engine) is a
   follow-up ticket; until it exists the office's desk or the engine calls it.
4. **The window** is daycare's (`care.booking_window`). A parent's join or stop for a month is refused once that
   month's window has closed: "<Month> club places closed on <d Mon>. To join or stop a club, message the school on
   WhatsApp." The page offers the first month whose window has not closed, so after the 25th it offers the month after
   next (the drawing's rule).
5. **The parent reads** clubs only through `pii.parent_clubs(parent)` (own children; `club_place` is the family record's
   kind) and acts only through `pii.parent_club(parent, child, club, month, join)` (own child only).

## Why
- Money in one function: three doors (parent page, office desk, engine) and one ledger; the same reason as `care_book`.
- Charging at join, not at the run, lets the parent pay the month they just joined in the same sitting (frame 6 lists the
  club line beside daycare).

## Open (for Nimish)
1. Which campus each club runs at, its capacity, and whether the office enters the five clubs of the old tool's November
   list (Taekwondo, Skating, Gymnastics, Chess, Hindustani vocals) or a new list. Nothing is seeded until then.
2. The office's Clubs tab (enter a club, its times and fee; see who is in it) is not drawn in SO-care.
3. Do clubs pause for school holidays (ADR 0157 Open 2, second half)? Assumed not: a flat month, as daycare.
