# Handoff: objective checker clean rate (step 3), 10 Dec 2026

skill_held_lo (10 Dec 12:34 UTC) scored clean 0.614 (27/44) against a bar of 0.8. The free run `skill_why_lo` (PR 1508) showed why.
**The checker was right on all 17 refusals: the "good" answers broke standard v5.** The prompt and sheet stay as they are.
These 17 held good answers are rewritten to meet the standard:

- 11 marked goods (P1/P2, written before v5). Six had no condition, though v5 says "nothing is left empty: write the likeliest condition" (rule 3).
  Two used verbs that show nothing ("comes up with", "observes", "reads ... independently").
  Two held two actions or repeated a nearest objective, and one had an assumption that did not say what was assumed.
- 6 gold goods:
  - K2-0834 had two actions and a story fixed at medium confidence.
  - G1-0110 had no condition.
  - G2-0899 and G1-0200 had an assumed action at medium confidence, and G1-0200 also repeated LO-G1-0178.
  - G4-1750 had low confidence with no written assumption.
  - G4-1498 repeated live LO-G4-1483.

Every held good passes the code rules (rules.check), and the objective tests pass locally (274).
Tune-split goods were not changed. Nothing about the maker's gold score changes, because `expect` is untouched.
Next: score once with skill_held_lo (≤₹336). If every bar passes, switch the prompt on, so that the 36 Cambridge-worded objectives get school wording through lo_write.
