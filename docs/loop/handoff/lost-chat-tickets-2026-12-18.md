# Handoff: tickets whose chat left the desk (live review 17-18 Dec)

- Live after PR 1700: Parents badge 4, page lists 1. Tickets for chats 2, 3, 4 (opened 12-15 Dec) are open, but the engine's
  desk list (Chatwoot inbox 3, status all) does not return those chats: closed, deleted or in another inbox in Chatwoot.
- Now: such a ticket is a row ("The chat is no longer on the WhatsApp desk"), counted like the badge; it opens a panel that
  says why it cannot be answered here and closes with a reason, only after the engine says the chat is not on the desk (`public.ticket_close`, migration 20270505100000; 'resolved'
  event keeps who and why). Spec u253. A chat the desk lists still closes through the desk.
- Open for Nimish: should a reply or close made in Chatwoot itself count on the ticket (ADR 0233 says only the console's)?
