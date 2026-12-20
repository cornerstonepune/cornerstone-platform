# 0264 — A small assistant each member of staff can ask (pilot)

Date: 2026-12-19. Status: accepted (Nimish, 19 Dec 2026: "start the development of all of this, even including the assistant as a pilot, so that we can at least start testing when people start using").
Goal: none — proved by packages/engine/tests/test_work_ask.py and apps/web/tests/u264-work-ask.spec.ts

## Why
Staff ask each other, or WhatsApp, for the same few things: what do I teach tomorrow, how is this lesson taught, how is a child doing,
what is pending on me, where is the instruction for an event. The school's records already hold the answers. Nimish wants a pilot
people can try now, that gets richer as staff record more (voice notes, observations, rubrics, lesson edits, task notes), and that is
safe and honest from day one.

## Decision
1. **Code reads, a model only writes.** `POST /work/ask` (engine, `work/ask.py`): the code picks the intent from fixed phrases
   (`supabase/seed/work_ask_words.json`: plan, how-to, child, pending, instruction; anything else is "not something I can answer yet"
   with the five examples), runs fixed reads (`work/ask_facts.py`) as that person, and gives the model only the facts, each with an id
   and the record it came from. No model decides which records are read. An intent prompt can be added later if the phrases miss too much.
2. **Only what the person may see.** Lessons and tasks are theirs; a child only if enrolled in a class they hold, or for those who read the
   whole school (`educator_gate.sees_all`). Asking about any other child is refused in a fixed sentence and nothing of the child is read.
3. **No name reaches the model or the log.** A child is "Child A" in the question, the facts, the answer and `ask_log`; the child's id is
   kept in `ask_log.people` and the website puts the first name back for the person who asked (`pii.read_child`, logged). A name typed in
   any other question, or inside a task's title, is replaced by "a child". Leaders read the log with stand-ins only. Staff are not named at all: a staff name typed in a question or a task's title becomes "a colleague", and an answer naming a member of staff fails the check. Every word of two letters or more of a name is kept out, a name of several words whole and by each word ("Sai Krishna" and "Sai"); the words come from `pii.name_words`, logged as the assistant's read. The history page puts a child's name back only while the person may still read about that child (`ask_readable_children`); otherwise it stays "Child A". The day's cap is checked before a recording is sent to be transcribed.
4. **The model's answer is checked by code** (`ask.problems`): only fact ids it was given, only numbers the facts, the question or the date
   hold, no child's name, no ranking words ("good at", "bad at", …). An answer that fails is replaced by the facts as bullets (model null in
   the log). With no facts, or a refusal, a fixed sentence is said and no model is called. Sources returned are those the answer used.
5. **Prompt `work_ask` v1** is seeded inactive with 14 gold cases (`work_ask_gold.json`) and the bar `eval.work_ask.passed` = 1. The route
   answers 503 "The assistant is not switched on yet." until it is active. All calls go through `adapters/llm.py` (fallback chain, budget).
6. **Voice.** The Ask box records, the website posts the recording to `POST /work/ask/voice`, `adapters/speech.py` (Sarvam) turns it into
   words (shown as "I heard: …"), then the same question. A spoken child's name goes to the speech service, never to the model.
7. **Log and thumbs.** Table `ask_log` (question as kept, intent, sources, people, answer, model, cost, helpful, via). A person sees only their
   own history; leaders (right `events`) read everyone's at `/work/ask/log`. One thumbs up or down per answer.
8. **Pilot switch.** Config `work.ask` = {"roles": [...]} or "all" (owner, founder, coordinator, head to start; a missing row means nobody), on
   top of Work being open (`work.on`, right `work`): `internal.ask_me()` / `public.ask_open()`, mirrored by `ask.open_to` in the engine and
   `askOpen` in lib/rights.ts. A cap of `work.ask_daily_max` (60) questions a person a day keeps the cost small.

## Consequences
- +1 table, +8 functions (table budget). Screens: SO-work-ask. Ask box on My day above On me; page `/work/ask`; `/work/ask/log`.
- First version reads: timetable lessons and their activity (steps, materials, rubric), the person's open tasks, events and playbooks, and a
  child's recent observations. Not yet: assessment results, reports, voice-note text, lesson edits. They join as facts, one read each.
- To switch on: `engine eval work_ask --version 1` (workflow "engine eval", purpose work_ask) must meet the bar; then set `"active": true`
  on the work_ask row of supabase/seed/prompts.json in a one-line PR.
