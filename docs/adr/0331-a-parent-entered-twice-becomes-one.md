# ADR 0331: A parent entered twice becomes one, and can be made two again

Status: accepted (Nimish, 30 Dec 2026, on merging the parents entered twice in five families "once the office confirms each is one person": "on all points, do whatever is required; you have my go ahead")
Goal: none — each parent is on the family's page once and gets a message once; proved by packages/engine/tests/test_parent_merge.py

## Why
The children file spelled some parents' last names in two ways, one a child, so its import made two entries of one person. A phone is held once, so the second entry has
none. Seven such pairs are in five families. Each email to parents goes to both entries, and the family's page lists the person twice.

## Decision
- `pii.merge_parent(keep, gone, who)` keeps the entry with the phone, its sign-in link and all that hangs on it. It takes the other's last name or email only where it
  has none of its own.
- It refuses, and changes nothing, when the two are of different families, when the entry to take away has a phone, or when anything but sent messages hangs on it.
- The entry taken away is kept whole in `pii.parent_merge`; `pii.unmerge_parent` puts both back as they were.
- The children file read again does not bring a merged entry back.
- No screen and no route calls it. The office says yes for a pair, then that pair is merged by a migration naming it.

## Not done
Nobody is merged by a likeness of names: two people of one family can share a first name, and only the office knows.
