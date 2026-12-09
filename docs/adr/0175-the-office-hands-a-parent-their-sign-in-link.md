# 0175 — The office hands a parent their sign-in link for the pilot (48 hours, once)

Date: 2026-12-08
Goal: none yet — the parent pilot's first sign-ins are the check (5-10 daycare families).
Status: ACCEPTED (Nimish, 2026-12-08: "go for all on daycare", the pilot before the WhatsApp number is ready)
Builds on ADR 0147 (the parent's session) and ADR 0164 (links hold no phone; pressing spends them). Changes neither.

## Context
A parent signs in only through a one-time link. Only the WhatsApp bot makes one, it is not switched on for parents,
and a link lasts 10 minutes, too short for a person to copy and send. The pilot sends links by hand from the school's
own WhatsApp.

## Decision
1. **An office member makes a parent's link** on the family page ("Copy sign-in link"), for a parent with a phone the
   school still gives back to them. Only the office (`namesMayShow()`).
2. **The token is made in the website and shown once.** Only its sha-256 reaches the database (`pii.office_wa_link`),
   as the bot's links do. It never goes into an address, a log or a row.
3. **48 hours, once.** The link row's limit moves from 10 minutes to 48 hours for links the office makes
   (`made_by` names the office member); the bot's links stay 10 minutes. Pressing spends it, as today.
4. The sign-in page adds one line: ask the school's office for a new link.
5. **One live office link a parent** (review of #1232): a new press closes that parent's older unused office links.
6. **A changed phone closes every open link** of that parent, the bot's and the office's, so a link sent to a wrong
   number stops working once the office corrects it.
7. **Only the door names a maker.** `made_by` is never blank, and app_engine may insert links only without it (a column
   grant), so a 48-hour link can come only from `pii.office_wa_link`.
8. **The link's address comes from the site's own setting** (`NEXT_PUBLIC_SITE_URL`), never from a request header; in
   production the action refuses without it.

## Consequences
- A link sent to the wrong number opens that family's page for whoever presses it within 48 hours. The press page
  already names the number's last four digits (ADR 0164 item 7), and the office sends only to the number on record.
