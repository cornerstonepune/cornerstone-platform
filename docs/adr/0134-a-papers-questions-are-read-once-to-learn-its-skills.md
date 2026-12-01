# 0134 — A paper's questions are read once to learn its skills (`sheet_subject`, the papers list)

Date: 2026-12-01. Status: accepted. Nimish gave the go to fix the Assessments board's slow queries on 2026-12-01; merging applies it to live.
Goal: none — proved by `packages/engine/tests/test_paper_skills_read_once.py` (nightly, not in the core; run by hand before merge) and migration
`supabase/migrations/20270224100000_sheet_subject_reads_questions_once.sql`.

## Why
"This page could not load" (DatabaseSlow, the website's 8 s): 8 of the week's 10 were on `/children/assessments`. A paper's
skills are its worksheet's skill set or its questions' own. Three queries asked that as

    skill s ... and (s.code = t.skill_set_code or s.code in (select i.skill_set_code from item i where i.id = any(t.item_ids)))

In `sheet_subject` the paper and the skills are in one query, so Postgres could not hash the subquery under the OR and ran it
again for every skill: 155 times a paper. `staff_sees_sheet` calls it for each paper of a class an educator may see, so every
list, count and menu number an educator with subjects opens paid for it.

The two lists (`papersCte`, `paperFacts`) ask it inside a lateral, where the subquery is hashed and the questions are read once
a lookup. Their cost was different: every skill in the school was scanned for each paper, and `papersCte` did the whole lookup
twice, once for topics and once for the subject.

## Decision
The questions' skill sets are collected into one array first, and the skills are then looked up by it. In `sheet_subject`
(migration), in `papersCte` (`apps/web/lib/queries-papers.ts`, which also asked it twice: topics and subject are now one
lookup) and in `paperFacts` (`apps/web/lib/queries-check-groups.ts`). No rule, table, signature or grant changes.

## Evidence (live, read only, `explain (analyze, buffers)`, 431 papers)
| | Pages before | After |
|---|---|---|
| the subject of one paper of 24 questions | 13,866 | about 90 |
| the subject of every paper, as `staff_sees_sheet` asks it | 3,119,212 | 19,677 |
| the papers list (before: `pg_stat_statements`, as a coordinator; after: `papersCte` alone) | 131,683 | 60,526 |

Same answers: the subject on 737 of 737 worksheets tried (every one in use, and 400 others); topics, skill names and subject
on all 354 worksheets in use (165 of them over several skills, 17 over none) and on all 407 papers of the list.

The tests compare `sheet_subject` with its old body. The two lists' answers are not guarded by a test: they rest on the live
comparison above and on the review of 1 Dec 2026, which compared 6,737 worksheets and found no difference.

## What it costs
Nothing is written or stored. The migration replaces one function, which takes no lock on any table.
To undo: a migration restoring the body in `20261222090000_who_sees_a_paper.sql` with `set search_path = public`.

## Not done
The lists still ask `staff_sees_sheet` of every answer rather than of every paper (Check answers, To do).
