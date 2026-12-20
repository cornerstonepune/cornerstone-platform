# Handoff: functional-audit-1220 (20 Dec 2026)

- What: two fixes from the 20 Dec functional audit (report: https://claude.ai/artifact/Lqars9PW2MdKC3T4SZ3EkR).
  1. Browser hardening headers on every answer (next.config.ts): X-Frame-Options SAMEORIGIN, CSP frame-ancestors 'self', X-Content-Type-Options nosniff (OWASP ASVS V14.4). Routes that set their own CSP (feedback shot, chat file) keep theirs; both apply.
  2. pii.office_add_birthday judged its date limits by the server's UTC date; now internal.school_day(tenant, now()). Migration 20270522090000 redefines the function on live; the original 20270501090000 is corrected so fresh databases match.
- Proof: nightly test_one_clock.py::test_no_migration_after_the_audit_reads_the_servers_date (red 19 Dec) passes on this branch; typecheck unchanged (LayoutProps errors are pre-existing, need next typegen).
- Live: the migration changes one live function. Merge waits for Nimish's OK.
- Not done here: nightly suite (38 browser + ~25 engine fails 19 Dec), payments since 9 Dec, attendance since 9 Dec, admissions hand-over gaps: see the report.
- loop-guard: next.config.ts counts as frontend, so the PR body needs a `Screens:` line. The headers touch every page and no screen's look; the body names S2-my-day (the console's home), as the config-only PRs 1722/1724 named one screen. loop-guard reads the body at push time only (pull_request opened/synchronize), so a body edit needs the next push to be checked.
