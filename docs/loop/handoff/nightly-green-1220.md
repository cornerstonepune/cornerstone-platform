# Handoff: nightly-green-1220 (20 Dec 2026)

- What: the full nightly suite (red every night since at least 16 Dec: 32 engine + 38 browser on 19 Dec) made green on
  main, by fixing what was broken, never by skipping. PR job also makes pull requests run enough of the suite (see below).
- Engine, real defects: records tidy could not read pii.observation as app_engine (migration 20270523090000, select
  child_id/tenant_id only); internal.role_rights never gave a new school's roles `child_health` (migration
  20270523090100, no row changes on live); 21 figure levels made 3-14 distinct questions, under one worksheet (each now
  16+, min_items raised; M_GEO_NET_COUNT, M_TALLY_NO_GATE, M_SYM_SIDES_COUNT now emitted); 32 prerequisite seed links for
  the shape and number skills; engine eval's EVALS list; data register words for birthday_by.
- Engine, tests left behind: ADR 0217 (grade lives in year_programme) for notices and one_clock fixtures; ADR 0244
  `figure` is one question type; ADR 0245 G1 topics in focus/week_note/topics; new prompt versions; renamed deploy step;
  observation dates on the school's day (failed only 18:30-00:00 UTC); web_check output at 80 columns.
- Engine, also: engine/cli.py back under its 400-line ceiling; prerequisite counts 282 -> 314 (the 32 links); message
  templates may be `push` (ADR 0267); holdout role seats: a special educator holds child_health (ADR 0234 gave it on live).
- Browser, real defects: a receipt printed the WhatsApp template where the amount in words goes (`one()` returned both as
  `words`; now `waWords`); Work's Playbooks and Duties and Setup's Live health had no link anywhere (Work tabs; a Setup
  area); child names on the Fees drawer's subtotal rows and receipt lines were not links (ADR 0186); cached reads threw
  outside a Next server (lib/kept.ts falls back to the plain read); shape questions (`figure`) showed no picture in the
  question bank (the engine's printed PNG, lazy); Make an assessment's card opened 100 px off a phone's left edge; My
  day's check/sign-off rows with no paper screen opened every class's list (now their class, at that stage).
- Browser, tests left behind: library rebuild (17 Dec: no Kind filter, 200 rows, "N questions"), Assessments' 4 stages and
  Topic/Skills/Levels/Progress columns and the Make card's types (ADR 0249), menu (Curriculum holds the bank), ADR 0186
  links, Work pilot rights, new topics, stock plurals, renamed staff tabs, a Caddy 502 without JSON (#1689), dates that
  only broke on weekends or after Wednesdays (u93, u101), cleanup of a task's own chat thread.
- CI: browser shards no longer stop at 10 failures (the 19 Dec full run left ~140 tests unrun behind them).
- Left to PR 1744 (audit thread): test_one_clock's migration-reads-server-date (20270501090000).
- Live follow-up (not done here, needs a run on live): `engine load` does not overwrite existing skill rows, so live keeps
  the old min_items for the 21 levels until a curriculum run (shapes_live) refills them; live also lacks the 32 drafted
  prerequisite links (the loader seeds them only into a school with none).
