# Handoff: gate 0, the Grades 1–4 map guards (ADR 0125)

**30 Nov 2026 · coordinator · branch plan/g1-g4-gate0.** Merge only on Nimish's go: it changes the database.

## What it is
Migration 20270225090000. Additive: new columns, guards, one view (`one_table`). It writes no curriculum row. The guards on objectives and their links are off
until a (grade, topic) is listed in config `rebuild.topics`, which ships empty, so every write behaves as before. The skill-retirement guard is always on.

## Proved on a clean database (bin/testdb fresh, Postgres 17, 30 Nov)
- Its own tests: 16 passed. Core: 237 passed, 2 skipped. Types: 3 passed. Lint clean. tests/test_layout.py passes. The migration runs twice.
- 54 outside attacks and 6 controls (a script naming a member of staff, a forged or edited proposal, wording or topic that is not what the checker saw, two competencies,
  no source, a row hidden in also_bands, a guard switched off by the engine's login ...): every attack refused, every control allowed; a superuser's bypass is counted
  by scoreboard row V1.
- Each of the 10 triggers switched off in turn makes at least one test fail.

## Not closed (ADR 0125 says so)
- Anyone holding the engine's or the website's database password is a door. A topic's own subject change is not guarded.
- `no_source` is a claim the database cannot prove; the checker and the unit's approval do.
- Before the first topic is switched on: live connects as app_web and app_engine (ADR 0046), and the publish step writes `proposal->'row'`.

Merged main 1 Dec: the migration is now 20270225090000 (it was 0223), because main applied 0224 to live first and `db push` refuses an older number. Same SQL.
