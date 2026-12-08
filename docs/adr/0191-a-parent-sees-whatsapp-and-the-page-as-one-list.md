# 0191 — A parent sees WhatsApp and the page as one list of messages

Date: 2026-12-08
Goal: none yet — checked when the first pilot family's WhatsApp question and its answer show on their Messages tab on live.
Status: ACCEPTED (Nimish, 2026-12-08: "parents can also track tickets, communications inside the portal. All of this is,
these are not disjointed platforms"; five-tab drawing approved "parent console is good to go")
Builds on ADR 0147 (parent desk on Chatwoot), ADR 0150 (class desk), ADR 0190 (the parent frame).

## Context
A parent's questions reach the school two ways: WhatsApp (a Chatwoot chat the class desk answers) and the page's forms
(rows in `pii.parent_request`). The parent home shows only the second. A parent who asked on WhatsApp cannot see the
answer anywhere but WhatsApp, and staff notes live in the same chat.

## Decision
1. **Messages is a tab** of the parent frame: every chat of the parent's number and every request sent on the page, one
   list, newest first, each with its state in a chip.
2. **The engine reads the chats** (`GET /desk/parent-chats?phone=`) and returns only what the parent and the school said
   to each other: `private` notes and activity lines never leave the engine.
3. **The phone comes from the session**, never from the address: a parent can only ever read their own number's chats.
4. **No new table.** Chatwoot stays the record of a chat; `pii.parent_request` stays the record of a page request.
5. "Ask the school" opens the concern form (a question, not an absence).

## Consequences
- A page request and the chat it was relayed into can both show (the relay posts the request as a private note, so
  the chat card then holds only the school's public reply). Joining them is a later step once requests carry their
  conversation (`parent_request_chat`).
- With DESK_SEND off, school answers are private notes, so parents see no reply on the page either: same as WhatsApp.
