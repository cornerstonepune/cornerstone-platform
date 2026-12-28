# Handoff: Assessments, a filter by type of paper (28 Dec 2026)

Nimish, 28 Dec 2026: "home assessment, class practice, evaluation, that should be there ... along with some color coding for each of these."

- `/children/assessments`: a Type row of tags with counts (Class assessment, Home assessment, Evaluation, Class practice always; Chosen paper and Earlier paper only
  where the grade has them). The address is `?kind=…`, as before, so old links hold. `?kind=evaluation&status=all` is in the email to Achal and Neha.
- `pick` (show.ts) now cuts by type, so every type's count is known; with a type and no grade the page opens on a grade that has it, the person's own first.
- One colour a type, in the tag and in the row (`[data-ptype]` in blocks.css). The hues are borrowed from the tokens the way ADR 0279 item 5 borrows them for areas:
  no token added, never red, amber or green. DESIGN.md §0 rule 11 asks for a line in `tokens.json` → `meanings`; that file is plan-only, so the line is still to be added.
- A paper is listed by the name printed at its top where every copy has the same one; more than three topics read "Mixed topics", "each question at its own level" reads "Mixed levels".
- No old evaluation is marked "to be deleted": the 67 were withdrawn on live that morning (undo-withdraw-67.sql in the project files), so none is listed.
- Everyday job `paper-type` added to docs/ux/nav. Test: u306.
