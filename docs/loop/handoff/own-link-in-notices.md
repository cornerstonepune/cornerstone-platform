# Each parent's own link in a notice (ADR 0300)

- `{parent}` and `{link}` in a notice's words, email only. Engine: `desk/messages.py` (`_own_words`), `adapters/own_link.py`. Site: `app/api/own-link/route.ts`.
- The engine finds the site by `TICKET_SITE_URL`, else the origin of `DESK_SIGN_IN_URL`; the key is the `ENGINE_KEY` both already share.
- Unverified until a test send on live: that the live engine reaches the live site. "Send a test" on a draft with `{link}` proves it, and mails only the writer.
- No real send to parents: Nimish approves the words and the send.
- Later: WhatsApp with a template that has places for the name and link.
- Daycare families only (ADR 0301): `audience.care` = "YYYY-MM", read in `internal.message_audience` (migration 20270617090000).
