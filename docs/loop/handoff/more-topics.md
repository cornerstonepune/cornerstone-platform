# Handoff — a paper takes as many topics as the educator adds

Date: 2026-12-10.
Ask (Nimish): Make papers starts with 3 topic lines; an "Add another topic" button adds more (e.g. 6), each with its own
skill, level and how many; added lines can be removed.
Done: `MakerLines` (apps/web/app/(app)/make/lines.tsx) adds/removes lines past `least`; Make papers (3 to start) and a
child's own paper (/make/custom, 4 to start) keep every line the address carries, so a paper of 5+ comes back whole.
The engine (`/papers/plan`, `/papers/make`, `/child/{id}/paper/plan`) and the form already take any number of areas;
the only cap was the website's fixed line count. Layout unchanged otherwise: the UX batch B2 restyles this page.
Test: tests/u1430-add-another-topic.spec.ts (5 topics, one added line removed). u39, m2, m4, p4, s11 pass locally.
u47 "placeholder fits" fails locally on main too (font metrics), not from this.
Unverified: how a long paper (6+ areas) lays out in print; the PDF is the engine's and was not changed.
Screens: S20-assessments (Make papers lives on the Assessments page), S26-make-custom.
