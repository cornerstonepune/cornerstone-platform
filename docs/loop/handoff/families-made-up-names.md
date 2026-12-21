# Handoff: staging long-name family uses made-up names

Screens: SO-families

## Done
- `deploy/staging/seed_demo.py`: the long-name demo family added in PR 1771 carried real Cornerstone names (copied from live to match their length). This repository is public, so they are replaced with made-up names of the same length (surname 25 chars, a 26-char parent name).

## Open
- The real names stay in git history (PR 1771 commit afb61e42). Removing them from history needs a rewrite of `main`: Nimish's call.

## Unverified
- Nothing on live changes; staging gets the new names on its next reseed.
