# 0143 — The family record: formed from any parent's number, placed by a seeded rule, reached only by the office

Date: 2026-12-06 (night). Status: decided by the planner, unattended (ADR 0142: build without waiting on Nimish); every item is his to reverse.
Goal: none — the goals are the five lines of slice `family-record` in `scoreboard.json` (PROJECT.md M8). Brief: `docs/loop/notes/school-os.md` §2.

## Context
The children file (`private/children-details.csv`, read by code; this session looked at its heading row, counts, and the distinct "Programs" spellings, which hold no name, number or date)
has 143 children, two parents a row, and a "Programs" text in 29 spellings. Counted on 6 Dec: grouping by the first
parent's mobile gives 135 families; grouping by any parent's mobile gives 131. Four pairs of brothers and sisters are
listed with their parents in a different order (mother first for one, father first for the other).

## Decided
1. **A family is every child joined by a shared parent mobile, first or second parent** (not the first parent's only, as the
   brief says). The brief's rule would split four sibling pairs and break "brothers and sisters are linked through their
   family". A number is one parent's (`pii.parent` unique phone per school).
2. **The "Programs" text is read word by word.** It is comma-separated words; `programme_word` seeds the 13 words the 29
   spellings are made of (a grade at a campus, or daycare). A child with one grade word is placed; no grade word (daycare
   only), two grade words, or a word not in the table goes on the exceptions list. Adding a word is an insert.
3. **Campuses where the text names none** follow GLOSSARY (Neev PG–K1, Gurukul K2–G4): Playgroup is Neev; K2 and the
   grades are Gurukul. Nursery and K1 run at both, and the file always says which.
4. **Next year's programme** is the grade whose order is one more, at the same campus if a `programme_word` offers it
   there, else at the one campus that offers it (K1 at Neev moves to K2 at Gurukul). No campus, or two other campuses:
   exceptions list. "Grade 5" is seeded as offered (ADR 0141 item 10), so a Grade 4 child is placed in Grade 5. Daycare
   carries over as it is; the office corrects it. Every child is "continuing" for 2027-28; the year's joining date and new
   or continuing for 2026-27 come from the file's "Date of Joining".
5. **An existing child is matched, never made twice**: same first and last name (spaces and case aside), and the same
   birthday when both have one. One match: that child. Two: exceptions list (`name_matches_two`), never a guess. None: a
   new `child` row with no class. An active child the file does not name goes on the list (`not_in_file`).
6. **A child with no grade is not made a `child`** (a `child` row needs a grade): a daycare-only child or one whose text
   is unknown is on the exceptions list by name and file row, in `pii.family_exception`, until the office deals with it.
7. **Who reaches it**: the access kind `staff`, the one Setup's names use today: the 'everything' group sees all of it;
   any group with 'own' compares a column that is never a staff id, so an educator sees no row. A new kind would mean
   altering `access_reach`'s word list, an existing table (brief rule 4). The 'everything' group includes the special
   educator (as for staff names today); F3's grievance roles are decided there.
8. The data register gains an entry "family", so the register's version changes and consent given before covers the
   earlier version only. No parent has been asked yet.
9. Core's code is `engine/family/`, a shared part of `workflows.json` that imports only `engine/core`; `tests/test_layout.py`
   holds it to that.

## Why
Each is the careful reading of the file, the one that never guesses a child's place, and each is a seeded row or one
rule to change.

## Not decided here
Leavers (the file has none marked); sections for 2027-28; daycare's own design (not tonight).

## Added 2026-12-07 (review of #1024, PR 1030; planner, unattended, his to reverse)
10. **A row with no readable mobile finds its family through its child**, not by making one: a child the row matches
    who is already in `family_child` brings that family; else an exception of the school with the same first and last
    name and a `family_id` brings it. Only when neither exists is a family made. A second run of the same file makes
    no family and no parent.
11. **A number is one person's.** When a parent's number is already held (in the record, or earlier in this run) by a
    parent of another first or last name (spaces and case aside), this is a different person sharing a household
    mobile: the number still joins the family (item 1), but this parent is recorded with no phone and found again by
    family and name. The unique phone per school (`pii_parent_phone_idx`) stays.
12. **Matching a child needs an active child.** An inactive child of the same name is not matched. Every active child
    a row names, placed or not (daycare only, unknown, two grades, or a name matching two children), counts as named
    by the file: none of them is listed `not_in_file`.
13. **Two families by their numbers**: when a row's numbers belong to two families already in the record, the row
    goes to the older (`family.created_at`, then `id`), and the row is listed `two_families` for the office. Code never
    merges families. New reason in `pii.family_exception` (migration `20270225100000`); the Families page words it
    "Two families".

## Added 2026-12-07 (review of #1024, PR 1037; planner, unattended, his to reverse)
14. **The import reaches a child's name only through logged doors.** Live the engine runs as `app_engine`, which has
    no rights on `pii.child` (migration `20261021090000`). Matching a child by name is `pii.match_child(school, first,
    last, birthday, actor)` (active children only, logged `match_child`); a new child's name is written by
    `pii.add_child(child, first, last, birthday, actor)` (logged `add_child`); a name for the `not_in_file` list is read
    by `pii.read_child`. Migration `20270225110000`, add-only. The school's today is `settings.school_today`, not
    `internal.school_day`, which the engine cannot call.
15. **A child already in another family stays and is listed.** When a matched child is in family Y and the row's
    numbers give family X, the child stays in Y (never moved) and the row is listed `two_families` with the child and
    family X, so the office sees both.
16. **Playgroup children can be under two.** A birthday reads for ages 1 to 10 (`AGE_YEARS` in `engine.core.people`,
    was 2 to 10): a child of 18 months is a playgroup child, not a typing slip.

## Added 2026-12-07 (reviews of PR 1040 and PR 1045, issues #1041 and #1046; planner, unattended, his to reverse)
17. **Next year is exactly one grade up** (item 4 as written): the grade whose `grade.ord` is one more. A grade no
    `programme_word` offers is never skipped: no campus offers it, so the child is listed `no_campus` for the office.
    PR 1045's `programme.next_year` took the lowest offered grade above, because #1024's visible test expected
    Playgroup → K1 when no word offers Nursery; that test was wrong and is replaced on `plan/t1046`. On the real seed
    every grade up to Grade 5 has a word, so both readings place every child the same way.
18. **The Families search reads only what it finds.** The website reaches a child's name only through `pii.read_child`
    (logged). Searching by reading every child's name logged reads of names the office never saw. The search goes
    through `pii.find_children(school, text, actor)`: it compares inside the database and logs `find_child` for each
    child it finds; the page then reads names (`pii.read_child`) only for the children of the families it shows.
    Migration `20270225120000`, add-only. "This year" on both family pages is the school's latest year that has
    started (`starts_on <= today`), so in the summer gap next year is still the one after it, never none.
