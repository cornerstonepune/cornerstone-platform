# question-objective v2: the checker judges the pick

- skill why (9 Dec 18:10 UTC, run 48370188928): the checker refused right picks over lines 6 and 9 (confidence, assumption, reason wording), much of it code-written ("no word of the words is in ...", "(words: ...; chosen: ...)"), and called objectives with no range "inexact". Clean 0.105.
- v2 adds "What the checker judges": the chosen code only (lines 1-5, 7); notes are never a fault on their own; an objective naming no range fits any range of its doing.
- Next: load_settings, skill_eval_question_objective (<= Rs 175). If it passes, a PR sets active: true, then link_questions_g1..g4, then curriculum_sign_g1..g4.
