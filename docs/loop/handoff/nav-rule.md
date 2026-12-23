# Handoff: the navigation rule and its check (23 Dec 2026)

- Asked: Nimish, 23 Dec: "create a rule/principle thats always followed for any of future developments in the portal". ADR 0294.
- The rule is five lines at the top of `docs/ux/nav/README.md`, named in CLAUDE.md §4.
- `check.mjs` (CI `web` job) holds pages, jobs and ways to it without a browser. `jobs-walk.mjs` (`walk as everyone`, `bin/ci-walk`) does each everyday
  job the way `ways.json` writes it, on the made-up school. Both warn.
- Screen change: the skills bar in a class's list opens that child's Learning view (`components/children/children-table.tsx`).
- The tool was repaired once, before the measure was fixed: another day of My day is a place, ticking a row is a press (that is where Print copies and
  Send are), and `--also` opens a family that is late and has asked something. Scores before the repair cannot be held against scores after it.
- The walks' sign-ins hold the roles held on live (`walk_logins.py`); before, the coordinator saw "No class linked to you" on the made-up school.
- Next: after ten pull requests in a row with no warning, set `NAV_BLOCK=1` in ci.yml and bin/ci-walk.
- Not checked: the parent's own pages (`/parent`) are on the list of pages, and their everyday jobs are not written yet.
