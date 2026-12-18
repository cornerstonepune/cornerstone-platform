# Handoff: notices-one-place (18 Dec 2026)

- What: ADR 0257. /notices is the one place (writer + side panel + one table); /messages 308s there; Tickets holds Queue + How we're doing; Draft a notice for me (engine POST /desk/notices/draft, prompt notice_draft v1 seeded inactive).
- Live DB: migration 20270506090000 replaces message_approve only (reads audience.on/until). No table change.
- To switch on AI drafting: Anthropic credit topped up, then `engine eval notice_draft --version 1` on the server; activate v1 when 6/6. Voice needs SARVAM_API_KEY (already used by K2 voice notes; unverified on live).
- Proof: u257 (3), u193 (4), u233 (5 changed: tabs), u171; engine test_notice_draft. Pre-existing on main: test_school_notices 2 failures; u233 1-2 school-clock flakes ("2 h" vs "1 h 59 min").
- Next (asked 18 Dec): one template library for every message the system sends (receipts thread waits on its shape).

## 18 Dec, after merge (PR 1711 live)
Live check at 1440 and 390 found two faults, fixed in the follow-up PR: "Draft it for me" squeezed its words into a one-word column on a phone (flex-1 with no basis), and the State chip's words were cut off at 1440 ("Meta is checking the Whats…"). Next: the message template library (one editable store, preview before every send; list of senders in /mnt/project-files/message-templates/senders-today.md).
