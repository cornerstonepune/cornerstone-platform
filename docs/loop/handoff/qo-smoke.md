# Handoff: question-objective smoke cases (9 Dec 2026)

Done: smoke.json cases each list a fitting objective (G3/G4 addition strategies LO-G3-0938, LO-G4-1335; G2 English
case is now dialogue punctuation with LO-G2-0676; G3 English 1066 name is its stored title). Why: eval run 48379806640
scored smoke 0.4; three of five cases had no objective that fits, so the maker's forced pick was the only outcome.
Next: merge, deploy, `load_settings`, re-run `skill_eval_question_objective`; if every bar passes, a PR sets `active: true`.
Unverified: that the three failures were exactly the no-fit cases (the run log prints only the totals).
