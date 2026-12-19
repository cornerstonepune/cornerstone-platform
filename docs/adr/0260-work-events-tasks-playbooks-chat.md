# 0260 — Work: events, tasks, playbooks and staff chat in the console

Date: 2026-12-18. Status: accepted (Nimish picked option C, 18 Dec 09:56 IST; standing pass to build SO-* screens).
Goal: none — proved by packages/engine/tests/test_work.py

## Why
Nimish, 18 Dec 2026: events (Sports Day, Learning Showcase, Annual Day) run over WhatsApp; nothing is on record and a new
coordinator starts from scratch (the Learning Showcase instruction first-pager was missed by a new coordinator and searched for by another).
He wants events as projects with owners and tasks, tasks with conversations and states, urgent nudges, a peer chat where
"@name … by next week" becomes a task, a view of what is pending on each person, and a daily WhatsApp note, built inside the
console, all at once ("I don't see them as phases"), fully usable on a phone, "as easy as Asana". Decision page:
https://claude.ai/artifact/ESJAGqeywGFFF88fo9BMfA (v2).

## Decision
1. **Built here, not a second app.** Plane and Vikunja (both AGPL) give ideas only: Vikunja's task fields, Plane's fixed state
   groups. The staff chat ports Nimish's own Argus chat rules (only admins make rooms; a newcomer reads from when they joined; a
   mention in a work chat brings the person in; task changes are system lines).
2. **Seven tables** (migration 20270510090000): playbook, playbook_step, school_event, task, chat_thread, chat_member,
   chat_message. The website writes them only through doors (public functions); the engine reads them and writes `task.alerted`.
3. **A task keeps what it was given.** Made from a playbook step, it snapshots the instructions, do's, don'ts and documents (`how`,
   `docs`), so a later edit to the playbook never changes work already handed out. Due = event date − days before; Sunday moves
   to the Saturday before. A new event date moves every task not done by the same days.
4. **Done asks for the must-send documents.** Each must be ticked as sent, or a reason written. The select bar's Done skips such
   tasks (they need their own Done).
5. **Who may.** Right `work` (every role) to see and do one's own work; `events` (owner, founder, coordinator, head) to run
   events, give work to anyone and mark urgent; `playbooks` to keep playbooks. An event's owner runs that event. The owner of a
   task moves its state and own date; who asked or runs the event changes the rest. Events are not secret: everyone with Work
   sees them.
6. **Chat reading** comes from facts, not member lists, where it can: a class chat from today's class grants, an event chat from
   the event's owner and task people, a task chat from the task's owner and asker, Staff notices for all (posting needs `events`).
   Direct chats and rooms use members. No realtime service: an open chat asks `chat_since` every 4 s; web push (ADR 0237) for
   the rest, because the console's own sign-in is not Supabase Auth.
7. **Pilot switch.** Config `work.on` = {"roles": [...]} or "all". Starts with owner, founder, coordinator, head for the January
   mini events; Annual Day (March) is the first full event, with every educator.
8. **WhatsApp stays for outside the school and for nudges**: a 7:30 morning note, an urgent task unseen after 30 minutes, an
   emergency broadcast. A member of staff's number is `pii.staff.phone`, kept as +91 and ten digits (`internal.indian_mobile`),
   set by the person or whoever runs Staff (`staff_phone_set`); `phone_ok_at` marks their "yes" to the first message, and until
   then the note goes by email. On 18 Dec live had 1 of 21 numbers.
9. **Not built:** hand-made daily repeats (On me is computed), Gantt charts, time tracking, and parent tickets (ADR 0233 stays
   their home).

## Consequences
- Table budget +8 tables, +41 functions (supabase/table-budget.json). Rights `work`, `events`, `playbooks` added to
  `access.rights` and to `internal.role_rights` for new schools.
- Screens: SO-work-on-me, SO-work-events, SO-work-event, SO-work-new-event, SO-work-task, SO-work-playbooks, SO-work-chat
  (design/wireframes). A ninth menu line "Work" (Events, Playbooks, Chat) after My day; On me is My day's first tab.
- Files in chat (Nimish via coordinator, 18 Dec: follow the Documents precedent): table chat_file, bytea in Postgres, 4 MB a
  file, pictures scaled to 1600 px in the browser first because the database plan has a small disk budget; an unsent file is
  swept after a day. Read only through public.chat_file, which keeps to who reads the chat.
- Nudges (engine/work): push on; WhatsApp (UTILITY templates cs_work_urgent, cs_work_morning, approved at Meta first) and
  email stay off in config work.notes until the school turns them on. Morning note once a day per person (change_log row).
- Draft from last year's files: prompt playbook_draft v1 seeded inactive; route POST /work/playbooks/draft answers 503 until
  `engine eval playbook_draft` meets its bar and the prompt is switched on. Nothing is saved without the person's Save.
