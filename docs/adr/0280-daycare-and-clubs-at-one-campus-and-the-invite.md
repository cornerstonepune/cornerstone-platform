# 0280 · Daycare and clubs run at one campus from January 2027, and the office invites parents from the desk

Date: 2026-12-22 · Status: accepted (Nimish, 22 Dec 2026: "January onwards - Daycare and Clubs/Classes will only happen at the Neev
campus ... what will be the default message going to parents on whatsapp ... this will go live today itself")
Goal: none — proved by apps/web/tests/u280-daycare-one-campus.spec.ts, packages/engine/tests/test_care_campus.py and a live check
Changes: ADR 0159 item 4 (the parent picks the campus), ADR 0175 (a sign-in link is copied by hand from the family page)

## Context
A note alone would leave a parent reading "only at Neev" above a button for Gurukul. 13 January bookings and all five clubs were
loaded from the December sheet at Gurukul. 30 of the 31 January families also have older school fees due, and the parent's Fees page
hid what was coming up whenever anything was due, so none of them could see their daycare total there.

## Decision
1. Config `care.campus` {campus_id, from}. From that month a daycare version is written at that campus whoever writes it (one trigger on
   `care_booking`). A school without the row books at any campus.
2. The parent's daycare and clubs pages say it, and the campus is no longer a question. The daycare page leads on to the total to pay.
3. The migration moves the clubs and gives each standing January booking a new version at Neev: same days, fee and due date.
4. Fees: what falls due by the end of next month shows under "Coming up" with its total, also when something is due now.
5. The desk (/fees/care) gains **Tell parents**: every family with a child, those with last month's or this month's places first, the message as
   the parent reads it, and one WhatsApp button a parent. The press makes that parent's sign-in link (`pii.office_wa_link`: once, 48
   hours) and opens WhatsApp with the message written in (config `care.invite`). Nothing is sent from the console: the office presses send.
   It needs the rights `care` and `families`.
6. A run-out link says to message the school, not to send "hi": the bot that answers "hi" is not on.

7. The office opens a payment claim's screenshot from the desk (`POST /fees/claims/screenshot/get`); until now the page said it could not.

## Rejected
- One broadcast to every parent: each message carries that parent's own link, and a new template waits for Meta's approval.
- The link kept out of the WhatsApp address (ADR 0175 item 8 keeps it off our own): it is the message itself, works once, and still
  needs the parent's press.
