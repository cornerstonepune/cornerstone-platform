# 0136 — The skills a paper may be drawn from are read from an index, once for each sort of question

Date: 2026-12-01. Status: accepted (Nimish, 1 Dec: "Yes, fix them", asked of the slow skill lists).
Goal: none — proved by `packages/engine/tests/test_drawable_skills_index.py` (its plan test is in the core) and migration
`supabase/migrations/20270224110000_item_drawable_skills_index.sql`.

## Why
Staff see "This page could not load" while making assessments: the page gives up at 8 s. Planning and making a paper
both list the skills it may be drawn from (`w2_print/shelf.py` `_catalog`), and for each skill the list gathers the
registry skills of every question a paper may draw. On live, read only, 1 Dec ~23:30 IST, for the school's 33 taught
skills: 72,719 pages, 10.4 s. Over time (`pg_stat_statements`, since 23 Oct): 71 calls, mean 2.9 s, max 14.2 s.
Two causes. Each of some 39,000 questions is read whole from a 137 MB table, which is where the seconds go (8.8 s of the
10.4). And each is asked what kind it is and whether that kind is approved, though only 875 sorts of question differ.

The slow "skill lists" first reported to Nimish (4 to 6 s) were the website's query before CP-55 (16 Nov), counted
together with today's: it has run in about 0.1 to 0.2 s since. This is the one that is slow today.

## Decision
1. `item_drawable_skills_idx` on `item (skill_set_code, tenant_id, difficulty, fmt, template) include (skill_codes)
   where status = 'active'`: the columns the list and `drawable_item` read.
2. The list asks `drawable_item` once for each distinct sort (level, format, template, skills) instead of once for each
   question. `drawable_item`, the one rule of what a paper may draw, is not changed. A sort is kept when the rule vouches
   for at least one question of that sort with those same skills, so the answer is the old one as long as the rule only
   admits active questions that have a level. A rule that came to admit a draft, or a question with no level, would have
   to change this list too.

## Evidence
- Live, read only: the old list and the new over all 155 skills, 0 rows different either way.
- A fresh test database (28,700 questions, vacuumed as `bin/testdb` leaves it, every skill, jit off as on live):

| | Pages |
|---|---|
| before | 78,649 |
| the new query without the index | 35,669 |
| the index with the old query | 70,805 |
| both | 18,160 |

  With both, every read of `item` is an `Index Only Scan` on the new index. In that database every question may be drawn.
- **The saving shrinks as questions that may not be drawn grow** (the independent review's measurement, local): a sort
  none of which may be drawn is read to its end. With 14% of the questions stopped or unconfirmed the pages are 0.6 to
  0.8 of the old; with 24% stopped or 49% unconfirmed they are more than the old (96,489 against 86,379; 99,732 against
  50,658), and with no level confirmed 176,330 against 8,813 (184 ms against 7). They are pages of a small index, not
  of the table: no such case passed 0.4 s there. Live today: 43,513 of 43,841 may be drawn, and the other 328 have no
  skill or no level, so the list never reads them. Read the pages again when a whole grade's unconfirmed bank is loaded.
- Live without the index: the new query alone read 50,455 pages in 8.4 s, so both halves are needed.

## What it costs
- About 4 MB for 28,700 questions; live has 43,841 active ones, so about 6 MB (the database is 301 MB).
- A SHARE lock on `item` while it builds: reads go on, writes wait. `bin/push-migrations` gives up after 3 s of waiting
  for the lock and tries again (as ADR 0130).
- Every new or relabelled question is written to one more index. A question's entry in it may not pass 2,704 bytes: 50
  skill codes of 32 characters fit, 80 do not (live's longest is 85 bytes).
- An index-only read visits the table for rows on pages changed since the last vacuum (live: all 17,569 pages are
  visible today). After a large rewrite of the bank the list is slower until autovacuum has run.

## Turned down
- Keeping the list in memory between requests: an approval or a stop would be seen late, and a stopped kind drawn.
- Keeping each skill's registry skills in a column: a second copy of what the questions say.
- Changing `drawable_item` or `question_type_of`: every paper reads them; this list alone was slow.
