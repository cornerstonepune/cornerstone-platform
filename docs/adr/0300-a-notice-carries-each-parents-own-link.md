# ADR 0300: A notice can carry each parent's own link, by email

Status: accepted (Nimish, 24 Dec 2026: "get the permant link live and then tell me how to share with parents"; the words and any real send still wait for his yes)
Amends ADR 0243 (a message says the same to everyone) for email only.
Goal: none, proved by packages/engine/tests/test_parent_messages.py and apps/web/tests/u300-own-link-in-notices.spec.ts

## Context
Every parent now has one lasting link (ADR 0298). The office could send it one family at a time only: a notice says the same words to everyone.
245 of 272 parents have an email. The link is worked out from a secret only the website holds, and the engine sends the notices.

## Decision
1. A notice's words may hold `{parent}` (first name) and `{link}` (their own link). Two buttons beside "Add a link" put them in. Any other word in curly
   brackets is refused, since it would go out as typed.
2. **Email only.** The Home page and WhatsApp show everyone the same words, so with either mark in the words those two ways are off.
3. The engine fills the marks in as each email goes. It asks the website for the link (`POST /api/own-link`), with the engine's key, naming the queued send
   and never the parent. The website answers only for an approved email still waiting to go. The link is stored and logged nowhere.
4. A parent with no phone number has no link (ADR 0298): their send fails and says why. If the website does not answer, the send waits and is tried again each
   minute; other notices still go.
5. The writer's test shows "Parent" and a sample address that opens nobody's page. It fails when links cannot be made, so an Owner cannot approve a notice that
   would not go.

## Rejected
- Giving the engine the website's secret: that secret also signs every sign-in cookie.
- Making all the links first and storing them: they would be readable by anyone who can read the table.

## Left open
- WhatsApp: Meta must approve a template with places for the name and link, and an unverified school may start 250 chats a day.
- An email account two people share opens the page for both.
