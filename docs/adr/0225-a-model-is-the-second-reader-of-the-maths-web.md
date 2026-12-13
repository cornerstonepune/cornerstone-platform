# ADR 0225: a model is the second reader of the maths web

Status: accepted (Nimish 13 Dec 2026: use the Gemini free tier to finish the maths web; key set as the repository secret)
Goal: none — the checker step of the maths web (ADR 0223); proved by `packages/engine/tests/test_web_check.py` and, on live, by `web_check_gold` meeting the bar in config curriculum.web.check before any verdict is written.

## Context
ADR 0223 put the maths web in `objective_link`: 186 needs and 19 same-idea links on the place value and add/subtract
strand, made by code from the objectives' words, all `proposed`. The table refuses a link checked by its own maker. Read by
eye, a share of them are wrong: lane rules put Roman numerals with reading numbers, negative numbers with comparing, ordinal
words with counting, so "reads a 3-digit number needs Roman numerals" was proposed. No person has time to read 205 links.

## Decision
- `engine curriculum web-check --strand S` sends each proposed link (its kind, and the two objectives' grade and words; nothing
  about any child) to prompt `objective_link_check`, in batches of config `curriculum.web.check.batch`. The prompt row's model
  is `gemini-3.5-flash` (free tier); `llm.fallback_models` applies as for every purpose.
- `--gold` scores the reader on `supabase/seed/curriculum/web_link_gold.json`: 58 real links of the live run, labelled keep or
  send back from the two objectives' words, plus 2 planted backwards ones. catch = wrong links sent back, clean = right links
  kept; bar `curriculum.web.check.bar` (0.85 each). The labels are Claude's, not an educator's: a person's label wins.
- `--apply` marks each read link `checked` or `sent_back`, `checked_by` = `model:<model>`, and only with the active prompt
  version. Version 1 is seeded inactive; it is made active only once its gold score meets the bar.
- deploy-engine writes the repository secret `GEMINI_API_KEY` into the server's .env as it does `ANTHROPIC_API_KEY`, over
  ssh on stdin, never on a command line.
- Runs: `web_check_gold`, `web_check_dry`, `web_check_apply`.

## Consequences
- A sent-back link stays in the table with its reason in the call's flow_run; the code's lane rules that made it are the
  next fix, so the same wrong link is not proposed again.
- The free tier allows about 20 calls a model a day (config `llm.fallback_models` note): gold is 3 calls, the strand 11.

## Amendment, 13 Dec 2026: the rules fixed where the reader found them wrong
Gemini (catch 0.917, clean 0.941 on gold) read the 205 live links and sent back 108. 73 were the code's own rules: Roman
numerals in the reading lane, negative numbers in the comparing lane, ordinal words and dot patterns in the counting lane,
"counts objects" under every lane at any grade, and steps below with bigger numbers. Nimish chose (card, 15:22 UTC) to fix the
rules, not apply the verdicts. Now: own lanes `neg`, `roman`, `ord`, `dots`; a step below never has bigger numbers; a lane leans
on another at most `cross_grade_gap` (1) grades back; reading/writing, sequences and odd/even no longer lean on counting
objects. `web --apply` retires (never deletes) the proposed links the rules no longer give. Offline on the same 85 objectives:
168 links, 42 of the 108 sent-back ones still proposed (mostly ones this ADR's author holds right, e.g. column methods need
place value), 89 of Gemini's 97 kept ones still there, 37 new; the second reader then checks all of them again.
