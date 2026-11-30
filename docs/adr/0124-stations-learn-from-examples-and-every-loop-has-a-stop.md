# 0124 — Curriculum stations learn from worked examples, and every tuning loop has a stop

Date: 2026-11-30. Status: direction accepted (Nimish, 30 Nov 2026: "whenever I increase this kind of a scoring bar to 0.90, the
system keeps on iterating"; "it has like the context from some 50, 80, 100 examples"; "I want the high quality checker to be in
place, but creating some high thresholds then gets that system in an endless loop"). The numbers below are proposed, not accepted.
Goal: none — proved by `engine skill eval <station>` and by docs/loop/notes/g1-g4-scoreboard.sql reaching its targets; the goal
file is written on Nimish's yes to the brief.

## Decision
1. The bars are not raised; the proposed 0.90 is withdrawn. On 30 cases a station truly right 90% of the time passes a 0.90
   bar 65% of the time, so a loop against it chases luck. The present bars stay as floors.
2. A station is shown worked examples. Today the `write` frame has no slot for them (`supabase/seed/skills/_frame/write.txt`).
   ACCEPTED (Nimish, 30 Nov, "yes, fine"): 45 maths rows marked once by him and shared by the three spine stations, 30 shown and 15
   held back, code refusing any overlap; none from addition and subtraction, the pilot. The earlier 80 a station is withdrawn.
3. Structure is decided by code and the database (exact); judgement by the floors plus the list of failing cases; proof by a
   person's blind sample.
4. Every loop stops. Proposed: 3 versions a station, one retry a row (already `RETRIES = 1`), a rupee ceiling; then report and ask.
5. The one context document is docs/loop/notes/g1-g4-consolidation-brief.md; its scoreboard is the definition of done.

## Not decided
The database changes in section 5 of the brief. Each gets its own ADR and migration after Nimish's yes.
