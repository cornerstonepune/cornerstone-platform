# 0289 · Three trial seats on the demo site

Date: 2026-12-22 · Status: accepted (Nimish, 22 Dec 2026: coordinators try everything themselves, as educator, coordinator and parent)
Goal: none — proved by signing in to each seat on the staging site after a reseed

## Why
The coordinators should try the console before the school uses it. The story school (ADR 0278) was deep in Grade 2 only, had one
coordinator sign-in, and nothing told a newcomer what to try. A scan could not be tried at all: nobody has a paper the demo school printed.

## Decision
1. Three seats, one class each (Grades 1, 2 and 3), so three people never change the same class. A seat is two sign-ins, a
   coordinator and the class's educator, plus a parent family opened with Copy sign-in link. Two sign-ins, not one person with two
   roles: that is how live works, and each sign-in shows exactly what that role sees.
2. Each of the three classes is filled the same way: activities with steps, materials, what to watch for and how to mark; papers,
   notes, observations and parent questions (`deploy/staging/seed_classes.py`).
3. What to try is the console's own work: one event, "Try the console", whose jobs sit on each person's My jobs
   (`deploy/staging/seed_trial.py`). No separate guide to keep.
4. Each class has a sample pack: six papers the console printed, filled in with digits and made to look scanned. It is read by the
   box reader on the server, with no outside account. `deploy/staging/aws-config` names a region and holds no key.
5. Staging uses live's own speech key, so speech becomes words there too (Nimish, 22 Dec: "use the same key there"). It exists only in the
   live server's `.env`; each staging deploy reads that one line and passes it straight to the staging server.
6. The repository is public: seats are numbered, and who sits where is told outside it.

## Not chosen
One sign-in holding both roles: it hides what an educator cannot see. The masked copy of live: its words are scrambled (ADR 0278).
