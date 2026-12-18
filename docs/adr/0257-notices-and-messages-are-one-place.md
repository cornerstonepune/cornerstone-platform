# 0257 — Notices and messages are one place; Tickets holds its own numbers; Draft a notice for me

Date: 2026-12-18. Status: accepted (Nimish's standing pass to build screens; he reviews after).
Goal: none — proved by apps/web/tests/u257-notices-one-place.spec.ts and packages/engine/tests/test_notice_draft.py

## Why
Nimish, 18 Dec 2026 (live review): "notices and messages can be incorporated as one thing"; "who is it for can come alongside the
notice on the right panel"; "if you publish a notice, how will parents even know?"; notices should go "through WhatsApp, through
email, on the panel, or all of them"; attachments; "an AI assist, where a teacher can upload a voice note, record, give the
context, and the system creates the notice"; and "tickets need not be a separate page … the performance should be within that".

## Decision
1. **One page, /notices.** The writer: title and words (with Draft it for me) on the left; a panel beside it with who it is for
   (grade; campus, class and fees once email or WhatsApp is picked), how it goes (Home page, Email, WhatsApp, All), the reach and
   a folded preview. Below: every notice and message in ONE table with filter tags (All, Waiting, Live, Past) and the row's next
   step (Send a test, Approve and send, Stop, Withdraw).
2. **Two paths, chosen by what was picked.** Home page only and no file: Publish at once behind the families-count confirm, the
   notice door as before (ADR 0193). Anything that leaves the console (email, WhatsApp) or carries a file: a draft, tested on the
   writer's own phone and email, then a founder approves (ADR 0243, unchanged).
3. **The event's day and the Home page's last day** travel on a message as `audience.on` / `audience.until`; migration
   20270506090000 replaces only `message_approve` so the Home notice it makes carries them. No table changes.
4. **Attachments reach the Home page.** A notice made by a message with a file shows "📎 name" to the parent; the file is served
   by `/parent/notices/<id>/file` only when `pii.parent_notices` shows that notice to that parent. Notice words render the same
   small Markdown as the email.
5. **/messages** answers 308 to /notices (next.config.ts); the Parents tabs are Families, Tickets, Notices.
6. **Tickets keeps its numbers inside it.** "How we're doing" leaves the Parents tab row; the Tickets tab has two views, Queue and
   How we're doing (`components/frame/tickets-tabs.tsx`, `data-tickets-tabs`). Addresses unchanged.
7. **Draft it for me.** Record (MediaRecorder), upload a voice note, or type. The engine's `POST /desk/notices/draft`
   (routes/notices.py) hears a recording through `adapters/speech` (Sarvam) and asks the prompt `notice_draft` through
   `adapters/llm`; `desk/notice_draft.py` imports neither (the route passes them in) and checks every draft by code (title ≤ 60,
   words ≤ 1,000, no [placeholder]). Nothing is written or sent; the person edits the draft. The prompt is seeded **inactive** at
   v1 with 6 fixed cases (supabase/seed/notice_draft_gold.json) and the bar eval.notice_draft.passed = 1: it is switched on once
   `engine eval notice_draft --version 1` meets it. Until then the page says "Drafting with AI is not switched on yet."

## Not chosen
- A notice "kind" (event, holiday, urgent): a new column; the event's day covers most of it. Left for Nimish.
- Narrowing the Home page by campus or class: school_notice targets grades only; the page says so instead of pretending.
- Merging the two tables: school_notice and parent_message stay; a message's Home notice is shown once, as the message's row.
