# ADR 0233: every parent message is a ticket with a level, an owner and a deadline

Status: accepted (Nimish 14 Dec 2026, 10:25 UTC: "aligned on the parent communication you can go ahead and start the
build; this is a critical module - ensure all is properly done, frontend and functionality well tested")
Goal: none — proved by packages/engine/tests/test_ticket_clock.py, test_tickets.py, test_ticket_doors.py, test_ticket_escalate.py, test_ticket_dashboard.py and apps/web/tests/u232-tickets.spec.ts, u233-ticket-dashboard.spec.ts

## Context
Design: https://claude.ai/artifact/MwzttuzxDXtWSFpwzURWSR (thread "Formalise parent communication and tickets").
Today a WhatsApp chat lives only in Chatwoot; the class desk (ADR 0150) works its state out from Chatwoot each time
("waiting" / "answered") against one setting, `desk.answer_within_hours` = 24. A form (absence, concern, grievance) is a
`pii.parent_request` row. There are no issue types beyond Chatwoot topic labels, no levels, no owner per level, no clock,
no escalation and no alert. Nimish wants level 1-4 tickets, a reply deadline per level (level 4: one hour), people
tagged per level, email alerts that repeat until someone replies, and the history kept. Phase 1 is that spine, on the
test number, with sending to parents still off (DESK_SEND unchanged). Classification of free text and voice notes,
the conversation dump's issue types, health measures and calls are later phases.

## Decision
1. **A ticket is a row.** `ticket` (public; no names, no words, no phone): tenant, `source` ('whatsapp' | 'form'),
   `conversation` (Chatwoot id, int, for whatsapp) or `request_id` (pii.parent_request, for form), `class_label`
   (the chat's / child's class label `class-<grade>-<section>`, null = office), `type_code` (null = not sorted yet),
   `level` 1-4, `state` ('open' | 'resolved'), `opened_at`, `reply_due` (timestamptz), `replied_at`, `resolved_at`.
   At most one open ticket per conversation and one per request (partial unique indexes).
2. **A ticket's story is append-only.** `ticket_event`: ticket, `kind` ('opened', 'parent_wrote', 'typed', 'level_up',
   'level_down', 'replied', 'escalated', 'resolved', 'reopened'), `actor` (a staff name as signed, or 'engine'), `note`
   (a reason; required for level_down), `step` (escalation number, else null), `sent_to` int (how many emails went;
   0 = email off or nobody holds the role), `due` (an escalation's deadline, else null), at. Unique (ticket, due, step) where
   kind = 'escalated', so a repeat tick is a no-op and a ticket late again after a reply starts its reminders at step 1.
3. **Levels and types are rows the school edits** (Setup › Tickets), never code. `ticket_level`: tenant, `level` 1-4,
   `label`, `reply_minutes`, `clock` ('school' | 'always'), `owner_role` (role.code; null = the class's educators),
   `escalate_roles` text[] (role codes), `repeat_minutes`, `auto_close_days` (null = never). Seeded (design draft):
   4 "Urgent" 60 min always, owner head, escalate {founder}, repeat 30; 3 "High" 120 school, owner coordinator,
   escalate {head}, repeat 120; 2 "Normal" 600 school (one school day), owner null, escalate {coordinator}, repeat 240;
   1 "Low" 600 school, owner null, escalate {}, repeat null, auto close 3 days. Role codes that do not exist in a school
   are skipped (no FK on the array; the seed uses codes the role table has: check and use the real codes for head and
   founder/co-founder).
   `ticket_type`: tenant, `code`, `group_label`, `label`, `level`, `active`, `ord`. Seeded from today's topics and
   form kinds: absence 2, concern 3, grievance 4, admissions 1, transport 2, events 1, other 2 (the dump replaces them).
   An unsorted ticket takes config `tickets.default_level` (2). A new school gets both seeds by trigger (as desk_reader).
4. **The clock is code, pure** (`engine/desk/clock.py`, no I/O): `due(start, minutes, clock, hours, closed_days)` in
   Asia/Kolkata. 'always' = start + minutes. 'school' counts only minutes inside config `tickets.school_hours`
   (`{"start": "08:00", "end": "18:00", "weekdays": [1,2,3,4,5]}`, ISO weekdays) and not on a `school_day` of kind
   'holiday'; a ticket opened outside hours starts counting at the next opening.
5. **Opening.** Chatwoot's webhook (`/hook/chatwoot`) also takes `message_created` with an incoming (message_type 0),
   non-private message: no open ticket for the conversation → open one (type from the chat's topic label if any, else
   null; level from the type, else default; class from the chat's class label; event 'opened'); an open ticket →
   event 'parent_wrote' only; a resolved ticket resolved less than 3 days ago → 'reopened', state open, level +1 (max
   4), new `reply_due`, `replied_at` null. A form: a trigger on `pii.parent_request` insert opens a 'form' ticket of
   type = the kind. The webhook stays signed (router.signed) and idempotent per Chatwoot message id.
6. **Replying.** The desk's Answer (`inbox.answer`, ADR 0150) records 'replied' and sets `replied_at` if null, whether
   it went to the parent or stayed a note because sending is off; "Save as note" (`as_note=True`) records nothing.
   Close records 'resolved'. A form's answer (pii.answer_parent_request or its equivalent) records 'replied' + 'resolved'.
   Level up/down and type changes come from the desk's ticket view; lowering needs a reason. A type change sets the
   type's level only if it is higher (a level never drops by itself).
7. **Escalation tick** (`engine/desk/escalate.py`, `tick(conn, tenant, now, mail)`): every open ticket with no
   `replied_at` and `now >= reply_due`: step = 1 + floor((now - reply_due) / repeat_minutes) (repeat null → step 1
   only). For each step not yet recorded: email the holders today of `escalate_roles` and of `owner_role` (staff with a
   live `staff_role_grant`, emails from `pii.staff` through a logged pii door, never selected by the engine role
   directly), insert 'escalated' with `sent_to`. Auto-close: an open ticket of a level with `auto_close_days` whose
   last event is older → 'resolved' by 'engine'. The email names no parent and no child and quotes no words: level,
   type, class, how late, and a link `<site>/children/parents?t=<ticket id>`.
8. **Where the tick runs.** The engine's lifespan starts one background thread (not when ENGINE_STANDBY is set) that
   every 60 s takes `pg_try_advisory_lock` and runs `tick`; `engine desk tick` runs it once by hand. No new workflow.
9. **Mail** is one adapter, `engine/adapters/mail.py` (Gmail API, service account with domain-wide delegation,
   `GOOGLE_SERVICE_ACCOUNT_JSON` + `TICKET_ALERT_FROM`, scope gmail.send). Unset → nothing is sent, `sent_to` = 0 and
   the ticket view says "Email alerts are off". deploy-engine.yml writes the two secrets like the desk's.
10. **Who sees a ticket** is who sees its chat today: the class's educators (pii.my_ticket_classes) and the desk
   readers (every class). Access rows for the new tables follow test_access_every_table.
11. **Screens** (waived SO-*, drawn first): SO-ticket-desk (the class desk's queue gains Level, Type, Due and Owner
   columns, filter tags by level and "Late" with counts, and the ticket view gains Type, Level up/down with reason,
   and the story) and SO-ticket-setup (Setup › Tickets: levels and types, edited in place behind a confirm).
12. **Nothing reaches a parent.** DESK_SEND is untouched. Live: the migration and the two secrets wait for Nimish.

13. **The story keeps the level, and Setup's edits are kept** (14 Dec, with the dashboard). `ticket_event.level` is the ticket's level after the
   line, written by the database doors, the form trigger and the engine for opened, level_up, level_down, reopened (and typed when it raised the
   level), so every level move reads "to level N". Setup's edits of `ticket_level` and `ticket_type` land in `change_log` by trigger
   (`internal.change_kept`), with who and why. Story lines are stamped with `clock_timestamp()` so two lines of one transaction keep their order.
14. **The dashboard** (/children/parents/dashboard, drawn in SO-ticket-dashboard) reads `public.ticket_dashboard(days, group)` and
   `ticket_dashboard_totals(days)`, which keep to the caller's classes through `internal.visible_tickets()` (the one place who sees a ticket is
   decided; `my_tickets` reads it too). Group by type, class, level or educator (the actor of a ticket's first reply). Tickets, medians, missed
   deadlines and reopened count tickets opened in the period; "open now" and "late now" count every open ticket, so a ticket late for weeks does
   not vanish from a 7-day view; the sparkline is the last 8 ISO weeks. Missed = answered after its deadline, or unanswered past it. The repo holds
   no terms, so "Term" is the last 90 days. Red only for late now above zero and missed at 15% or more.
15. **Review fixes** (14 Dec, fresh review before merge). Steps count per deadline (item 3): before, a ticket answered once and late
   again got no more alerts. The queue shows a chat's open ticket, else its latest closed one. The dashboard's first reply is the first
   'replied' line ever, and a deadline the tick recorded as passed stays missed after the parent writes again. A configured mailer that
   sends nothing writes "the email could not be sent" on the step (the step is not retried; the next step emails again). Known limits:
   a chat with children in two classes is ticketed to its first class label; "by educator" groups by the name as signed, so one person
   signing two ways shows twice. Erasing a form (pii.parent_request) keeps its ticket and story with `request_id` null.
16. **Founders have the whole desk** (Nimish, 14 Dec 2026, 13:04 UTC: "founders should have access to everything, not just like
   read only ... Akanksha as a founder will be responding a lot to these tickets"). `founder` joins `desk_reader` (with coordinator
   and head), seeded for every school by `internal.desk_readers`, so a level 4 alert's link opens for a founder and they answer,
   re-level and close like the coordinator.

## Not now
Classification and voice notes (needs the dump), the WhatsApp menu, health measures, staff mentions, calls, a
WhatsApp alert to the head (sending is off), backfilling tickets for chats from before this ships.
