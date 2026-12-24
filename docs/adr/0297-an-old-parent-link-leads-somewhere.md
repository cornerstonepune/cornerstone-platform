# ADR 0297: An old parent link leads somewhere

Status: accepted (Nimish, 24 Dec 2026: "this cant be the case everytime right ? why does this link need to expire")
Amends ADR 0147 item 2, ADR 0164 item 7 and ADR 0175 (the page an old link shows). Who a link signs in is unchanged.
Goal: none, proved by apps/web/tests/u298-old-parent-link.spec.ts

## Context
A sign-in link works once, for 48 hours. A parent goes back to the WhatsApp message and taps it again, as anyone would, and met "This link has run out"
even on the phone that was already signed in. 48 parents were sent a link between 22 and 24 December.

## Decision
1. **A phone already signed in goes to the family's page** from its own link, an old link, or the sign-in page. A link that is still good stays unspent.
   Only a good link for another parent stops at the page, with its warning (ADR 0164 item 7).
2. **Signed out, an old link offers one button, "Ask for a new link".** It files a ticket from the parent the link was made for, of the type `daycare`,
   because its desk (Kartik and Lakshmi) sends the links. Once a day for a parent.
3. **The button signs nobody in and shows nothing of the family.** The office sends the new link to the number on record, so someone holding a
   forwarded old link can only make the school write to the real parent.
4. A link the school never made has no button.
