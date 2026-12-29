# The menu by how a school is thought of (ADR 0321, thread "Make console navigation intuitive and measurable")

- 29 Dec 2026, slice 4 of the arrangement Nimish approved the same day (drawing `design/wireframes/SO-console-rearranged.html`). On top of
  slice 3 (PR 1868), which is on slice 2 (PR 1866).
- Headings Today, People, School day, Learning, Money (`lib/menu.ts` `RAIL_GROUPS`, `place`). New section key `care` (Daycare, clubs, bus); `staff` is a
  tab of `setup`; `/staff/leave` is also a page of Attendance. A page's `needs` may be a list of rights.
- The rail is open by default from 1200 px (`components/frame/rail.tsx`, `data-expanded="open|auto"`), cookie `cs_menu`.
- The title is in the top bar from 1200 px (`components/parts.tsx` `TITLE_IN_BAR`, `blocks.css` `.b-titlebar[data-in-bar]`).
- School setup's page is five parts (`app/(app)/setup/page.tsx`); `components/doors.tsx` is gone. Its pages are found by name in the search (`lib/places.ts` `setupPlaces`).
- Money's own tabs are not rearranged yet: that is slice 5 (Profit and loss, Money in, Money out, Bank, Reports), then profit and loss and the balance sheet.
