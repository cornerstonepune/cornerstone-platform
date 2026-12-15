# ADR 0237: the console installs on a phone and alerts staff of parent tickets

Status: accepted (Nimish, 15 Dec 2026: "when they have it on their phone, how they interact - on phone will we have this as a
webapp or anything else ?"; then "Yes, build and apply" on the card for one new live table)
Goal: none — proved by packages/engine/tests/test_ticket_push.py and apps/web/tests/u237-phone-alerts.spec.ts
Screens: SO-class-desk (waived SO drawing: one button inside the bell of ADR 0236)

## Context
ADR 0236 shows what waits on a person when they open the console. A teacher with the console closed still learns nothing.
A native app is a second codebase and two store reviews; WhatsApp to staff would mix school alerts into personal chats.

## Decision
1. **Installable web app, no native app.** `app/manifest.ts` (standalone, opens on My day, the school's mark as 192/512 icons
   from `app/app-icon/[size]`), `public/sw.js` (shows an alert, opens its page on tap; nothing cached offline). Android:
   "Install app". iPhone: Share › Add to Home Screen; Web Push on iPhone needs iOS 16.4 or later and the Home Screen copy
   (WebKit, "Web Push for Web Apps on iOS and iPadOS", 2023).
2. **Turn on per device, inside the bell**: "Turn on phone alerts" asks the browser, then saves the device through
   `push_subscribe`; "Turn off" removes it. On an iPhone not yet on the Home Screen it says how instead.
3. **Who is told** (`public.ticket_push_targets`): a ticket that opens or reopens → its class's staff (a grant on that class
   today), or for a ticket with no class the desk readers (coordinator, head, founders); each escalation step → the step's
   roles by a grant, the same people its email goes to. A form's ticket (opened by the database) alerts at its first escalation only.
4. **What it says**: "Level 2 parent ticket" (or "… late 1 h"), "Absence · Grade 1 A", and opens the ticket. No name, no
   number, no parent's words: a lock screen is seen by others.
5. **Sending**: the engine, with pywebpush (RFC 8291/8292; the library the Web Push docs list for Python), signed with the
   school's VAPID key. A device the push service calls gone (404/410) is forgotten. Push off (no key) sends nothing.
6. **Table `staff_push`** (one row per device: endpoint, keys, whose). The site writes it only through its two doors; the
   engine reads it only through `ticket_push_targets` and forgets through `ticket_push_gone`.
7. **Settings**: engine `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (mailto:), written by deploy engine from the repository's
   secrets as the email alerts' are; website `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (Vercel, then a redeploy).
8. **Only people with the tickets right**, as the bell: an alert never opens a page its reader cannot see. A step whose
   level names nobody (level 1) alerts nobody, as its email. A failed alert never undoes the ticket it is about; the
   push service gets 3 seconds a device.

## Rejected
- A native app (cost, two stores) and WhatsApp messages to staff (personal chats, Meta charges, a template per alert).
- Polling from an open tab: no use with the phone locked.

## Limits
- iPhone below iOS 16.4, or not on the Home Screen: no alerts (the bell's counts still show on opening).
- Mentions of staff do not exist yet.
