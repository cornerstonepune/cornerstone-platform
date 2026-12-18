# Handoff: wrong fee and ticket figures (live review 17-18 Dec)

- Parent Fees/Home: one box (Pay) or line (Home) per fee year from app/parent/data.ts parentYears (fee_due_steps for the
  family, same split as fee_year_account); never 2026-27 + daycare + 2027-28 added up as "Fees for the year".
- Families: a year's column says "₹X late" only for steps already due and unpaid, the rest "₹Y to come" (data.ts `late`).
- Parents' tickets: an open ticket with no reply is waiting on the page (lib/tickets.ts withTicket), timed from its opening, so the page agrees with the badge.
  Live cause: 4 open tickets (conv 2-5) never replied in the console; their chats were answered or resolved in Chatwoot,
  which the engine does not record (ADR 0233: only the desk's Answer/Close). Nimish's call whether Chatwoot replies count.
- Upload papers: the week line says how many pages were left unread. Spec u252; new door pii.parent_fee_years (migration
  20270505090000, read only; test_roles WEB_CALLS in the plan commit).

