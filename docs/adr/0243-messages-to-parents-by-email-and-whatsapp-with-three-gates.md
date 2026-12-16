# ADR 0243: Messages to parents by email and WhatsApp, from the console, behind three gates

Status: accepted (Nimish, 16 Dec 2026: "can we develop a feature and place it the right place where we can send bulk emails to them
with certain filters ... like want to start having communication also being managed through the platform"; "email can go from
admin@cornerstoneschool.in"; "the user should be able to format a message well, add attachments")
Goal: none — proved by packages/engine/tests/test_parent_messages.py
Screens: SO-parent-messages (Parents › Messages, /messages, a new tab beside Notices; drawing design/wireframes/SO-parent-messages.html)

## Context
Notices (ADR 0193) show on the parent Home page only; nothing reaches a parent's inbox or phone. The parents' WhatsApp number
(+91 91563 78364) is on the Cloud API, unverified: Meta allows 250 new chats in a moving 24 hours per business portfolio, and a
message a parent did not start needs an approved template. Live 16 Dec: 133 families, 240 of 267 parents with email, 260 with a phone.

## Decision
1. **One message, written once.** `parent_message`: title, words (bold, italic, lists, links), one https link, one file (PDF/JPG/PNG,
   4 MB), the ways (Home page, email, WhatsApp) and the audience (grades, campuses, classes, fees overdue or clear). A message never
   changes (trigger): to change a word, write a new draft. No delete.
2. **Who gets it.** `internal.message_audience`: email to every parent with an address by default, WhatsApp to one parent per family
   (the first listed who has a number) by default, both switchable. The page shows the count for every pick.
3. **Three gates, in the database.** `message_approve` refuses unless (a) the writer's test send to their own phone and email went
   (the engine sets `tested_at`), (b) Meta approved the WhatsApp template, and (c) the approver holds Owner. WhatsApp rows beyond
   what is left of Meta's 24 hours (`internal.whatsapp_left`, config `messages.whatsapp_day`, default 240) are refused, not queued.
4. **The engine sends.** Each minute (ticker, own advisory lock): submits new templates to Meta (one MARKETING template per message,
   name `cs_msg_<id>`), reads their state, then sends up to 25 per way: email through Gmail as `PARENT_MAIL_FROM` (admin@), WhatsApp
   through Meta's Graph API directly (not Chatwoot; a parent's reply still lands in Chatwoot). Addresses are read from `pii.parent` at
   send time; `parent_message_send` keeps family, parent id, way, state and a short error: the log the family page shows.
5. **Each way's form.** Email gets HTML (paragraphs, lists, links, bold) plus the file attached. WhatsApp gets *bold*/_italic_, plain
   lists, the file as the template header, the link as a "Read more" button; the page warns what will not carry over.

## Rejected
- Chatwoot campaigns or its template API: no per-family log, no gates, and Chatwoot runs on a temporary server.
- Sending to every parent on WhatsApp: twice the 250 cap; one per family keeps the campus news under it.
- Editing a sent or approved message: a parent must be able to trust that what was approved is what went.

## Needs
Repository secrets WHATSAPP_TOKEN, WHATSAPP_WABA_ID, WHATSAPP_PHONE_ID, META_APP_ID, PARENT_MAIL_FROM (and optionally
PARENT_MAIL_REPLY_TO), then deploy engine. The service account's domain-wide delegation must cover admin@. Unverified until the
first test send: Meta's template and send calls on this account.
