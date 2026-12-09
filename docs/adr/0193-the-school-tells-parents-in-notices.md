# 0193 — The school tells parents in notices, shown on the parent console's Home

Date: 2026-12-08
Goal: none yet — checked when the office publishes a real notice and a pilot family sees it on live.
Status: ACCEPTED (Nimish, 2026-12-08: the console "becomes a mechanism for us to deliver some notifications, news,
events"; parents look for "key announcements"; five-tab drawing approved "parent console is good to go")
Builds on ADR 0190 (frame), ADR 0174 (roles and rights), ADR 0171 (staff menu).

## Decision
1. **One table, `school_notice`**: title, a few words, an optional day (an event) and a last day it shows, the grades it
   is for (none = whole school). Written once; the only change is a withdraw. Never deleted.
2. **Who writes**: a right `notices`, by default the Owner, Head, Coordinator and Office. A confirm step names how many
   families will see it before it goes up.
3. **Where parents see it**: a "From the school" card on Home (the next three) and a plain list behind "See all". Not a
   sixth tab: the five tabs stay.
4. **Parents read through `pii.parent_notices`**, only their own children's grades and the whole school.
5. **No WhatsApp nudge yet.** A new notice reaching parents on WhatsApp needs an approved Meta template and the real
   school number: a later ticket, after go-live.

## Consequences
- A live migration (one table, its functions, a right): Nimish's go before main.
- Withdrawn notices stay as rows (what parents were told is kept).
