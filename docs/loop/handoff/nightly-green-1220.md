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
- Left to PR 1744 (audit thread): test_one_clock's migration-reads-server-date (20270501090000).
- Live follow-up (not done here, needs a run on live): `engine load` does not overwrite existing skill rows, so live keeps
  the old min_items for the 21 levels until a curriculum run (shapes_live) refills them; live also lacks the 32 drafted
  prerequisite links (the loader seeds them only into a school with none).
