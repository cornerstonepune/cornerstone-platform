# A short route to live for small changes (ADR 0325, 29 Dec 2026)

- `bin/ci-plan` decides the lanes; `bin/ci-since` says what a merge may take as proved; `bin/ci-walk` takes several roles; `docs/ux/layout-sweep.mjs --tabs N`.
- `.github/workflows/testdb-cache.yml` keeps main's saved test database; its key is the same line in ci.yml and loop.yml (test_gates.py holds them together).
- To get the fastest route: merge main into the branch just before its last push, so the merge holds the very files the checks passed on.
- To look at: the Actions summary of `plan` on any run says which lane it took and why.
