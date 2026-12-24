# ADR 0298: A parent has one lasting link

Status: accepted for the link (Nimish, 24 Dec 2026: "why does this link need to expire ... ideally a parent link should be proper, with an address
that identifies them"); item 4 waits for his choice on the card of 24 Dec, and nothing merges before it
Supersedes ADR 0175 items 2, 3 and 5 (48 hours, once). Amends ADR 0147 item 2 and ADR 0284 (the message's words on the link).
Goal: none, proved by apps/web/tests/u299-parent-lasting-link.spec.ts and packages/engine/tests/test_parent_lasting_link.py

## Context
The office's link opened once and lasted 48 hours, so a parent who changed phone, cleared a browser or tapped the message again had to ask for another.
An address made only of the family's name would open a child's records to anyone who can guess a surname.

## Decision
1. **One link per parent, with no end**: `/parent/<family name>-<16 characters>`. The name is for people to read and is never looked up. The characters
   are the key, 80 bits. The office gets the same link each time it takes one ("Copy sign-in link", "Send daycare booking link", Tell parents).
2. **The key is kept nowhere.** It is worked out from the site's secret, the parent and how many of their links were closed; the database holds its
   sha-256. The address is replaced at once, so it is in no history; the host's request log does see it, for as long as that log is kept.
3. **The first phone opens it with one press** (WhatsApp fetches links for a preview, so a fetch opens nothing) and stays signed in 400 days, the
   longest a browser keeps a cookie. Tapping the link again renews that. A phone an old link signed in counts as the first phone.
4. **Another phone is checked once.** It shows a six-digit code in a ready-written WhatsApp message to the school's number. When that message comes from
   the parent's own number, that browser opens. The number read is the one WhatsApp gave the chat (`contact_inbox.source_id`), never the contact's
   editable field. The chat is closed and opens no ticket. This needs nothing sent to a parent, so it works with DESK_SEND off and no Meta template.
5. **The office cancels a link** on the family's page ("Cancel link"): it opens nothing, and every phone signed in as that parent is signed out. The next
   link is a different one. A changed phone number closes the link too, as before.
6. Links already sent work as they did until they run out; the bot's 10-minute link is unchanged.

## Rejected
- The name alone in the address: anyone could open any family.
- A code sent to the parent on WhatsApp: it needs an approved Meta authentication template and sending to parents turned on.
- A code by email: 27 of 272 parents have no email on record.
- A password: one more thing to forget, and the office would reset it.

## Left open
- A parent whose link is opened by the office first meets the check on their own phone. Cancel link and send again gives the first opening back.
- The engine's webhook must be up for item 4. When it is not, the office cancels and sends a new link.
