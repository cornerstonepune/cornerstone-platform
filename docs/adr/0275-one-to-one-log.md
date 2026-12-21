# 0275 · The 1:1 log: what was said, what was agreed, and whether it was done

Date: 2026-12-21 · Status: accepted (Nimish, 21 Dec 2026: "There needs to be a mechanism where we are able to log 1v1s in the system, either
through a transcript or through a voice note or as a recording, and the system is able to generate like the action items ... So even like this
system itself becomes a complete repository of all 1v1 conversation. Their performances can be thought from that, what feedbacks we have given,
what has been acted on"; he pressed "Start the 1:1 log now" on the scope card, /mnt/project-files/feedback-loops/next-scope.md §3)
Goal: none — proved by apps/web/tests/u275-one-to-one.spec.ts, packages/engine/tests/test_one_to_one.py, test_one_to_one_draft.py and a live check

## Decision
1. **Where.** Staff › 1:1s (/staff/one-to-one), in every person's own menu beside Leave and Claims. A coordinator, deputy coordinator, head,
   founder or owner sees every member of staff with their last 1:1 and their open and late actions, and starts a new one from the person's
   line. Everyone else sees the 1:1s they had. Phone first.
2. **The talk.** Record it on the phone, upload a recording, or paste or type the words. The new 1:1 opens with the actions still open from
   earlier 1:1s with that person, ticked as they are talked through.
3. **Words only, never the sound.** Speech to text (Sarvam, ADR 0261's `/work/chat/hear`) takes at most 30 seconds a call, so the browser cuts
   the sound into pieces of 20 to 28 seconds at the quietest moment and sends each in turn (`apps/web/lib/voice-pieces.ts`): live while
   recording, or after decoding an uploaded file. Only the words come back; the sound is kept nowhere, not even for a moment on the server
   beyond its call. The words are kept on the phone until the 1:1 is signed, so a closed tab loses nothing. The phone's screen is kept awake
   while recording where the browser allows it (a sleeping phone stops the microphone).
4. **Summary and actions by the AI, signed by a person.** "Write the summary and actions" sends the words to the prompt `one_to_one_draft`
   (`engine/work/one_to_one.py`) with every name taken out first: the two people become "the educator" and "the coordinator", other staff
   "a colleague", children "a child". Code checks the draft (a summary, at most 12 actions, each with an owner of the two and a due date 0 to
   90 days ahead, no name). The coordinator changes anything and signs. The prompt is seeded off and switched on only once `engine eval
   one_to_one_draft` meets its bar (every fixed case); until then the page says so and the coordinator writes it.
5. **Kept as signed.** `pii.one_to_one` (in `pii`: the words name people) holds the words and the signed summary, written once by
   `one_to_one_sign` and never changed or removed (a trigger refuses). A correction is said at the next 1:1.
6. **Actions are tasks.** Each action is a `task` (source '1:1', `task.one_to_one_id`) on its owner, asked by who held the 1:1, so it is
   on their My jobs and late like any task. It is ticked on the 1:1's page by its owner, who held the 1:1, or a leader
   (`one_to_one_action_done`, not gated by Work's pilot).
7. **Who sees.** The person it is about, who held it, and coordinators, deputy coordinators, heads, founders and owners. The school has no
   line of who reports to whom and a coordinator's scope is the campus, so "their coordinator" is every coordinator. Nobody else; another
   educator gets "not found". The website reads only through the doors.
8. **Voice notes elsewhere use the same pieces.** "Say it instead of typing" (ADR 0274) goes back to two minutes, sent in pieces; a chat voice
   note's words (ADR 0261) are heard in pieces in the browser too. Before this a chat voice note over 30 seconds got no words.

## Why
A 1:1 is where feedback is given and promises are made, and none of it was written down. A record that is one recording and one tap to
sign, whose actions land on the same My jobs as all other work and come back at the next 1:1, is what makes "what has been acted on" a
fact rather than a memory. The educator profile (next scope §2) reads it.

## Not done
- Educators' My jobs: Work is still piloted (config `work.on`: owner, founder, coordinator, head) and My jobs reads through Work, so an
  educator sees their 1:1 actions on Staff › 1:1s until Work opens to all.
- No WhatsApp or push to the educator when a 1:1 is signed.
- Who said what (speaker labels) is not kept: Sarvam's REST call gives none.
