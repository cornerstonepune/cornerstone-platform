# ADR 0240: adults note what they see a child do, and repeats become patterns

Status: accepted (Nimish, 16 Dec 2026, decision card "Build the observation system now, starting with typed notes?": "Yes, build slices 1 to 4")
Goal: none — proved by packages/engine/tests/test_observations.py and apps/web/tests/u240-observations.spec.ts
Screens: S14-child (approved; the Notes tab becomes Observations, mock in the thread's design doc)

## Context
Educators (class, PT, arts) and parents see things about a child that no paper measures. Today they are lost: the lesson voice
note's "Incident" part is refused (voice_confirm.py), 26 activity observations sit unlinked, nothing finds a repeat.

## Decision
1. `pii.observation`: one row per thing an adult saw: child, day (today or up to 31 days back), area and optional theme from
   config `observation.areas` (the registry's 7 pillars + self-control, body and movement, arts and music; DRAFT until Akanksha
   confirms), colour on the NOTE (green strength, amber watching, red needs an adult today), words, source, writer.
2. Never changed (trigger): a correction or withdrawal is a new row that supersedes, by the writer or a minder of the class
   (owner, founder, coordinator, head, the class teacher). Red opens a follow-up a minder closes once, saying what was done.
3. Red words are shown only to the writer and minders. Red is never a pattern and never goes to parents.
4. A pattern = config `observation.pattern` (3 notes, same area, theme and colour, on 2 or more days, within 6 weeks).
5. The tab leads with what the school is noticing (Nimish, 16 Dec 2026, on the redraw: "yes this is better; lets go ahead and build it"):
   each open red follow-up, pattern to support, strength and repeat-not-yet-a-pattern in a sentence, its counts (notes, days, adults,
   weeks, from code), its notes and the next step for whose step it is; areas not written about in 6 weeks. Area and colour are small
   words; every note follows in one table as the evidence. Amber reads "To support".
6. Reach is the `learning` kind (access_table, child_data). The website writes only through five doors.

## Consequences
One table, nine functions. Parents see nothing yet: the term whole-child section (slice 5) needs Nimish's OK and consent rows
(0 of 146 children on live, 16 Dec). Voice/model split (slice 2), whole-child table (3), ticket → observation (4) follow.
