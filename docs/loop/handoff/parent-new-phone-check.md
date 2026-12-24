# Handoff: parent-new-phone-check (24 Dec 2026)

- What: ADR 0299. Migration 20270616090000 (ask columns on parent_wa_link, 4 new functions, config `parent.whatsapp_number` empty = off).
- After it is live: read the engine's log for "WhatsApp's own number read" on a real parent message; set the config to 919156378364; open a link on a
  second phone and send its message. If the page does not open, empty the config again.
