# 0181 — An assessment has a class report and a report per child, from signed-off papers only

Date: 2026-12-08
Goal: none — a screen, proved by `apps/web/tests/u184-assessment-report.spec.ts`.
Status: ACCEPTED (Nimish, 8 Dec 2026, from the educators: "Separate children report needed for a particular assessment ... a module
that generates an assessment level detailed report per child and as a class"; "you already have my approval". Features and screens
posted to him in the project thread the same day.)
Extends ADR 0168 (a question left out counts nowhere), ADR 0153/0179 (one design system, colour leads the row).

## Context
After sign-off an educator sees one line per child on the Results tab ("2 of 2"). To plan the next lesson she needs to see which
questions the class missed, which mistake was behind it and which children need a skill again; to talk to a parent she needs one
child's paper as a page. Both exist only as raw rows on the Check page, one paper at a time.

## Decision
1. **Two reports per assessment**: the class report (`/children/assessments/<key>/report`) and the child report
   (`.../report/<Sr. No.>`), plus every child's report as one printable file (`.../report/print`). Same reach as the assessment itself.
2. **Only signed-off papers count.** A paper not yet signed off is named ("not signed off yet") and joins when signed off, so the
   numbers do not move under the educator while she checks.
3. **A mark is one of five**: right, wrong with working shown, wrong, blank, left out. Blank, wrong and wrong-with-working stay
   three signals (CLAUDE.md); a left-out question (ADR 0168) is shown and counted nowhere.
4. **Question by question, per paper version**: children at different levels hold different papers, so tiles and the
   children x questions grid are per version (headed by its level); the by-skill view joins the versions.
5. **No rank.** Children are listed by Sr. No., never ordered by score; no percentile, no top or bottom. A score is the
   child's own "N of M".
6. **Who needs it again** is grouped by the mistake a person named, so the next lesson is planned from causes, not from scores.
7. **Print, no export**: A4 (class grid landscape), one page a child. No CSV: names stay in the system.
8. **Parents see nothing yet.** A parent's copy is a later decision of Nimish's (wording, and the two-approval report flow).
   Every number is computed in code from `item_result`; no table, migration or engine route.

## Consequences
- The Results tab and the assessment page link to the reports; the Check page and sign-off are unchanged.
- The kit gains the five mark states (`STATES`), so the grid, tiles and chips take their colour from tokens.
- Follow-ups not built: a parent's copy; comparing two assessments of one skill; the report reading a level's descriptor.
