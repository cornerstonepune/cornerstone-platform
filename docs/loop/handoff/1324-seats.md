# Handoff: teaching roles open no money screens; Curriculum lead (ADR 0199, #1324)
**State (9 Dec 2026):** built and tested locally; PR from `claude/project-thread-dh2vqf` after PR 1327.
**Where:** `supabase/migrations/20270319090000_role_seats.sql` (internal.role_rights replaced, same signature; the three roles
narrowed where never saved; curriculum_lead added), `packages/engine/tests/holdout/test_role_seats_hidden.py`.
**Live effect:** none of the three roles has a holder (9 Dec); Curriculum lead appears on Roles and access with nobody in it.
**Next:** each "can do" config list (people.decides, curriculum.review_roles, money.rules, stock.access, …) onto a switch, one per PR.
