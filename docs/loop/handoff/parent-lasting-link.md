# Handoff: parent-lasting-link (24 Dec 2026)

- What: ADR 0298. Migration 20270615090000 (columns on parent_wa_link, 7 pii functions, config `parent.whatsapp_number`, one line of `care.invite`).
- Waits for: Nimish's choice on checking a second phone. "Link alone" = drop the check in `pii.open_page_link` and the page.
- Order on live: the migration must be in before the site; the engine after it. After: prove the code message end to end with a test parent's phone.
