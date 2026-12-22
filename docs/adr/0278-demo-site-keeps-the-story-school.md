# 0278 · The demo site shows a made-up school with a story, not the masked copy of live

Date: 2026-12-22 · Status: accepted (Nimish, 22 Dec 2026: "whole point of creating the demo data was that we could fill in most of the data points as how we wanted")
Goal: none — proved by signing in as each role on the staging site after a reseed

## Why
The masked copy of live (ADR 0276) has live's real shapes, but its words are scrambled and most of live's newer parts are still
empty. It finds layout breaks well and cannot be shown to anyone: a coordinator opens a chat and reads nonsense.

## Decision
1. The staging server holds two schools side by side, each its own database: the masked copy of live, as it was, and a made-up
   school the site shows. Neither is wiped for the other. The made-up one is `deploy/staging/seed_demo.py` (people, families, fees) and then
   `deploy/staging/seed_story.py`, one connected term told through every screen: Sports Day from last year's plan and learnings, tasks
   with their own talk, chat lines that became tasks, an educator with six open parent tickets (one escalated), a full timetable with
   plans, materials and stock, one child's papers, reports, spoken notes and a parent's own page, lesson feedback, 1:1s with actions.
2. Every date is counted from the day of the seed, so a reseed always tells today. Rows are made through the site's own database
   functions where there is one. Nothing in it is a real person; phones are 55555xxxxx and emails @example.test.
3. `staging.yml` run by hand gains an input `school` (demo, the default, or masked): the one the site shows from then on.
   `reseed` builds that one again and leaves the other alone; a merge to main keeps whichever is showing. `mask-live.yml` still
   makes the masked copy every week for pull request walks (ADR 0275); it no longer reseeds the staging site.
4. It is never run on live: `seed_demo.py` refuses a DATABASE_URL that names a Supabase database, and only `build-seed.sh` calls it.

## Not chosen
Adding the story's rows inside the masked copy: its scrambled names and tickets would sit around the story on every page, and
nobody could test the seed against that copy. Wiping the masked copy: it is still the better school for finding layout breaks.

## Changes ADR 0276
Any line there that says the staging site is rebuilt from the masked copy every week, or shows only that.
