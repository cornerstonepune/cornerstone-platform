# Handoff: subject sheets load after English subject (10 Dec 2026)

- `load_all` ran `prompt_sheet.load` before `english.subject`, so a fresh database skipped the ENG sheets ("no subject") and the next load added them: test_loaders then failed at teardown with `public.prompt_sheet: 2` on PRs touching supabase/seed (run 48608959232).
- Fix: sheets load after `english.subject`. `load_settings` (deploys) was already right: subjects exist on live.
