# 0274 · How a lesson went, and what an event taught us: two feedback loops

Date: 2026-12-21 · Status: accepted (Nimish, 21 Dec 2026: "for every activity that an educator does, if an educator wants to log some kind
of an observation through a voice note or efficacy of that activity ... because we are also having a curriculum team which designs these
lesson plans"; "we had sports day event this time ... when we start with the sports event next year, the system itself generates the list
of learnings that we recorded so that we don't make those mistakes again")
Goal: none — proved by apps/web/tests/u274-feedback-loops.spec.ts and a live check

## Decision
1. **How did it go?** On a lesson's page (/period/<session>), once its day has come, who taught the class that day (its class teacher or
   subject educator, or who led it) or a coordinator, head, founder or owner taps Went well, Mixed or Didn't work, may add a few words, and
   saves. Saying again changes it (one per person per lesson). `lesson_feedback`, written only by `lesson_feedback_save`, which names the
   plan as it stood: the activity (`activity_code`) and the written maths lesson (`lesson_id`).
2. **Say it instead of typing.** A microphone beside each box: the recording goes to the engine's speech to text (`/work/chat/hear`,
   ADR 0261) and only the words come back into the box, to read and change before saving. No recording is kept. 28 seconds a go (Sarvam's call takes 30 s at most); tap again to add more.
3. **The curriculum team's view.** Curriculum › How lessons went (/setup/curriculum/feedback, right `curriculum`): one table of every plan
   something was said about, with counts of each answer, the newest words, and "Needs a look" when two or more said it didn't work or a
   third of the answers are "didn't work" (filter tag with its count). Each activity's own page lists every word said about it
   ("How it went in class").
4. **Event debrief.** Work › an event gets a Learnings tab: three questions (what worked, what broke, what to change next time), each a box
   anyone with Work adds lines to (`event_learning`, `event_learning_add`); the writer or who runs the event takes one away. Once the
   event's date has passed with no learnings, its plan asks for the debrief.
5. **Next time.** When the same event comes round (made from it, along that chain; from the same playbook; or the same name once numbers
   such as the year are left out: `event_before`), its plan opens with "Learnings from last time". A "change" or "broke" line goes onto the
   new plan as a task in one tap (who runs the event); one already on the plan says so. Last year's tasks still come in through "start from
   last year's event" (ADR 0260): the checklist and the learnings together.

## Why
The school runs the same lessons and the same events every year and kept no record of what went wrong. Both loops are one tap or one line
so they are actually used; everything else (flags, carrying into next year) is worked out from them.

## Not now
The educator profile, the 1:1 log and recognition (scoped separately for Nimish's go). Who sees an educator's lesson feedback is the
curriculum right, as the plans themselves.

## Follow-up, 21 Dec: who sees the card

Walking it on staging, the demo coordinator and founder were not shown "How did it go?". The page first used `isCoordinator()` (staff reach `all`), then read staff rows itself (PR 1773), but the staff tables' row rules hide a coordinator's own row and grants from the website. Migration 20270527090000 adds `public.lesson_feedback_may(session)`: the same who-may rule `lesson_feedback_save` holds, as one yes/no the page asks. One rule, one place.
