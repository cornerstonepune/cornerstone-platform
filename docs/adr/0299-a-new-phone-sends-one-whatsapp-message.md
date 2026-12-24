# ADR 0299: A parent's new phone sends one WhatsApp message

Status: accepted (Nimish, 24 Dec 2026, on the card of 09:15 UTC: "Parent messages us first")
Amends ADR 0298 item 4 (the link alone opens the page).
Goal: none, proved by apps/web/tests/u299-parent-lasting-link.spec.ts and packages/engine/tests/test_parent_lasting_link.py

## Context
A lasting link can be forwarded, and it shows a child's fees, progress and messages. Nimish first chose the link alone, then asked for a check. He
asked for a code sent to the parent; two WhatsApp providers say Meta lets only verified businesses send those, and the school was not verified on 16 Dec.

## Decision
1. **The first phone opens the link with one press, as before.** Phones already signed in stay signed in.
2. **Another phone is checked once.** It shows a six-digit code in a ready-written WhatsApp message to the school's number. When that message comes from
   the parent's own number, that browser opens, within 15 minutes. The number read is the one WhatsApp gave the chat (`contact_inbox.source_id`), never
   the contact's editable field. The chat is closed and opens no ticket. Nothing is sent to a parent, so it needs no Meta template and no DESK_SEND.
3. **The check is on while the config `parent.whatsapp_number` holds the school's number.** It starts empty, so it is off until one real phone has been
   tested on live. Emptying it switches the check off at once, with no deploy.
4. A parent who cannot send from that number asks the office, which cancels the link and sends a new one.

## Rejected
- A code sent to the parent on WhatsApp, for now: it waits for Meta to verify the school. It can take this one's place later.
- A code by email: 27 of 272 parents have no email on record.

## Left open
- A parent whose link was first opened by somebody else (the office, a forwarded message) meets the check. Cancel link and send again gives the first
  opening back.
- The engine's webhook must be up. When it is not, empty the config.
