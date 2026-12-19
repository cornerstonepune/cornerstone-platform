# 0262 — Work reach: every phone told, and proved

Date: 2026-12-19. Status: accepted (Nimish, 19 Dec 2026: staff leave WhatsApp only if the console reaches their phone as reliably).
Goal: none — proved by packages/engine/tests/test_work_reach.py and apps/web/tests/u262-work-reach.spec.ts

## Why
Phone alerts existed only inside the ticket bell (ADR 0237), and on 18 Dec live had 1 of 21 staff WhatsApp numbers (ADR 0260).
A person cannot be asked to trust the console over WhatsApp until the console proves it reached their phone.

## Decision
1. **A card, not a setting.** "Get alerts on this phone" sits at the top of On me and of Work chat while this device has no saved
   subscription, or one nobody has proved. Steps: install first on an iPhone (the bell's own words), Allow alerts, Send me a test
   alert, then the person says "It arrived" (the device is stamped, `staff_push.alert_ok_at`) or "It didn't arrive" (plain fixes).
   The logic is one hook, `lib/use-phone-alerts.ts`, shared with the bell.
2. **The test is push only**, to the caller's own devices (`POST /work/alerts/test`, `work/reach.py`); it is refused when Work is not
   open to the person (403) or push is not configured (503). It never goes by WhatsApp or email, whatever `work.notes` says.
3. **Reach on Setup › Staff**: a column (WhatsApp number saved and said yes; phones on; test confirmed) and a "Not reachable" tag
   with its count. Reachable = a proved phone, or a number the person confirmed. Read through `staff_reach()` (right `families`).
4. **Load WhatsApp numbers from a sheet**: two pasted columns, a dry run through `staff_numbers_plan()` (exact, else close name match
   by whole words; the number through `internal.indian_mobile`; refused as no match, two matches, bad number or named twice; a
   different number already kept is a change), then one Save through `staff_phone_set`, only for clean lines. A change is applied
   only when ticked. Nothing is saved before Save; the server matches again on Save and trusts nothing from the browser.
   "It arrived" counts only within 10 minutes of a test alert sent to that device (the engine stamps `test_sent_at` through `push_test_sent`).
5. **The count**: `work_badge()` = unread chats (one per chat) + unread mentions + my open tasks late or due today, three indexed reads
   (chat_member_staff, chat_message_thread, task_owner_open), none without Work. It is the number on the Work line (rail and tab bar),
   on the installed app's icon (`navigator.setAppBadge` from the page; the service worker from a push's `badge`), and in every Work
   push (`sending.send_push` adds it; `work_badge_of(tenant, staff)` is the engine's own door). Class chats and Staff notices the
   person is not a member of are not counted.

## Consequences
- +2 columns (`staff_push.alert_ok_at`, `test_sent_at`), +9 functions (budget 329 → 338). `push_subscribe` is replaced so a device that changes hands
  loses its proof; otherwise ticket alerts (ADR 0237) are unchanged.
- Screen: SO-work-reach (design/wireframes). The playwright build now has a placeholder `NEXT_PUBLIC_VAPID_PUBLIC_KEY` so the card
  is drawn; specs replace the browser's push API.
- Not proved here: a real push reaching a real phone (no push service in CI). The first live proof is a person pressing
  "Send me a test alert" on their phone.

The count only includes chats the person still reads (`internal.chat_open_to`: a class chat after a cover day, or after a class is given up, counts nothing) and not muted ones (a mention still counts). `muted_until` and `via_mute` are added with `add column if not exists`, as the chat basics (ADR 0261) add them too, so the order the two merge in does not matter. Parent-ticket pushes do not go through `sending.send_push` and carry no Work number.
