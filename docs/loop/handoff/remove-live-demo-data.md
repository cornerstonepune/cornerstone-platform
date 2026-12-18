# Handoff: remove-live-demo-data (18 Dec 2026)

- What: live holds no demo data now (Nimish, 18 Dec 05:35 + 05:41 UTC, "GO AND REMOVE THE DUMMY DATA"). Deleted on live in one checked transaction: 2 demo children, 1 family/parent, classes G2/K2 "Demo (sample)", staff Demo Educator/Coordinator/Admin, and everything hanging off them (9 fee lines, 3 care bookings + 13 slots, 1 club place, 10 register marks, 4 evidence, 4 observations, 1 note, 1 session, materials list + 12 lines, 6 role grants, 789 access_log, 3 password links, 1 draft test message, 20 change_log rows). Append-only triggers were switched off only inside that transaction and are back on (checked).
- Export of every deleted row: project files demo-cleanup/live-demo-export-2026-12-18.json (not in git: it holds names).
- Code: the Families list filter that hid families in 'Demo' sections is dead, removed. Staging seeds its own made-up school (deploy/staging/seed_demo.py), no 'Demo' sections.
- Kept: robot staff "Layout check (robot)" (nightly live layout check).
- Live after: 144 children, 132 families, 10 classes, 22 staff (21 active), 29 care bookings, 19 club places.
