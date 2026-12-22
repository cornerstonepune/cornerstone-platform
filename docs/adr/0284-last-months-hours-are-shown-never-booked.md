# 0284. Last month's hours are shown to the parent, never booked for them

Date: 2026-12-22 · Status: accepted (Nimish, 22 Dec 2026, in the daycare launch thread)
Goal: none — proved by packages/engine/tests/test_care_waits.py, apps/web/tests/u282-care-waits-for-the-parent.spec.ts and a live check

Nimish, 22 Dec 2026: last month's daycare and clubs "shouldnt be considred as default bookings, unless prents confirm from their
side", and the parents "will see the default selection" "from their last month".

This replaces ADR 0173 item 4 and ADR 0174 item 4 (no reply carried last month's hours forward on the 26th).

1. **Nothing is booked or charged without a yes.** `care_carry`, its engine command and its workflow are gone. The yes is the parent's
   press, or the office's Book when a parent has told the office.
2. **The parent's page opens with last month's week filled in**, says it is not booked, and books it as it stands or changed. A club
   the child had is marked, with its Join button.
3. **How it is kept.** For a month after one booked in the system, last month's booking is the source. January 2027 has none before
   it, so the bookings loaded from the school's December list become versions with status `proposed`: a week with no hours, rate, fee
   or charge. A loaded club place becomes one that never started. Every reader of a booking already asks for `booked`.
4. **The January charges are reversed**, not deleted. This includes the one booking the office had re-saved, because no parent has
   confirmed any of them. No parent had been sent a link.
5. **The office sees who has not answered**: Bookings, Clubs and Tell parents each show "Waiting for the parent" or "Not booked yet".
6. The message has two forms: `waiting` for a family with last month's places to check, `new` for the rest.

A club joined by a parent still runs month to month until the parent stops it (ADR 0170).

## The message and the way to report a problem (Nimish, 22 Dec 2026)
"well formatted; proper bullet points; and who do they reach out in case they face any issues". `care.invite` is now three sections with
bold headings in WhatsApp's own formatting: numbered steps, please note, need help. The daycare and clubs pages end with "Report a problem", which opens the
Ask the school form with type `daycare` picked (its label is now "Daycare and clubs"): owner and seen by the `ops` role (ADR 0263). The
Parent Desk's WhatsApp number is not in the message while replies from it are off (DESK_SEND); a link that does not open is
answered by replying to the message itself.
