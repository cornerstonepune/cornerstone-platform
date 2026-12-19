# 0267 — On me is one list from the school's records, with a duty rota, an evening note and word to whoever asked

Date: 2026-12-19. Status: accepted (Nimish, 19 Dec 2026: "a teacher should open the console the evening before and see tomorrow
already laid out, without anyone typing it, and get told when work she asked for is done").
Goal: none — proved by packages/engine/tests/test_on_me_records.py and apps/web/tests/u267-on-me-records.spec.ts
Screens: SO-work-on-me, SO-work-duties

## Why
On me (ADR 0260) listed hand-made tasks only, while My day's day flow (ADR 0239) separately showed lessons, attendance, parents
waiting and assessments. A teacher had two places to look and someone typed what the timetable already knew.

## Decision
1. **One door, `on_me(day)`**: one round trip, typed rows for the signed-in person, each worked out from the record it lives in (nothing
   copied, so a thing done at its source is gone at once): `task` (hand-made; the only kind with Done), `lesson` (sessions of the classes
   she holds, with the timetable's own rule: a grant naming a subject keeps that subject's lessons), `cover` (a one-day `cover_educator`
   grant, ADR 0167; one row a class with its lessons counted), `upload` (an assessment given out of her classes with no copy scanned yet),
   `notes` (parent notes of her classes still to sign), `ticket` (parent tickets waiting on her, through `my_tickets`) and `duty` (the rota).
   Rights are the pages' own: `today` for lessons, cover and tickets; `assessments` for scans and notes. Measured on the test database
   (480 papers and notes, 200 tasks): 16 ms.
2. **Late / Today / Tomorrow.** Tomorrow is the next school day: the weekdays `tickets.school_hours` names, not a day every campus is shut
   (`internal.next_school_day`). Hand-made tasks with no date or due later are Later, under All only.
3. **Duty rota**: table `duty` (title, place, weekdays, time, person, valid from/to). `duties_list` is read by everyone with Work;
   `duty_save` and `duty_end` need the right `events`. Page /work/duties, the menu's Work after Playbooks. A duty is ended, never deleted.
4. **Evening note**: `work.notes.evening` {on, at} (18:00 by default). The evening before a school day, once a person a day (a `change_log`
   row, table `work_evening`), by push: tomorrow's lessons, cover, duties and tasks due, for those with a device. The words are message
   templates (ADR 0258): `message.work_evening.push` and one line each `work_evening_lessons|cover|duty|tasks`. WhatsApp and email are not
   used for it: WhatsApp needs a Meta-approved template that does not exist yet. The 7:30 morning note stays.
5. **Tell the asker**: whoever asked for a task is pushed once when someone else marks it Done and once when it goes late (`task.alerted`
   keys `asker_done`, `asker_late`; words `message.work_task_done.push`, `work_task_late.push`). Done now writes its chat line even when the
   task's chat was never opened; a late task gets `Late: was due …` through `task_late_line`.

   Only tasks that go late or are done from now on tell their asker: the migration marks every task already late or done as told, and the
   runner looks back at most 7 days for a late task. Giving a task a new date clears the mark, so it tells again if it goes late again.
   The evening note reads the person's own rights (`internal.rights_of`), as `my_rights` does for the signed-in one.

## Not chosen
- A table of On me rows kept up to date: it would drift from the timetable and from the papers; a read is 16 ms.
- Lessons asked of the engine's `/timetable/my-day`: a second round trip, and the page would wait on two services.
- Repeating hand-made tasks daily: duties are the rota and lessons come from the timetable.

## Not built
Tickets use the door's rights, not a second check here. Assessments waiting for a scan count a paper given (`printed`, `with_teacher`) in
the last 45 days; an assessment with any scan in is not listed.
