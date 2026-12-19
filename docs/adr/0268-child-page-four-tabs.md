# 0268 · A child's page in four tabs

Date: 2026-12-19 · Status: accepted (Nimish OK'd the console-by-role map, 19 Dec 2026, batch B3)
Goal: none — proved by apps/web/tests/u268-child-four-tabs.spec.ts and a live check at 390 and 1440 px

## Decision
The child's page (`/growth/<id>`) has four tabs: **Overview**, **Learning**, **Notes**, **Reports**.
- Overview: the sentence, the count strip and the topic table (where the child is), what repeats, then "What adults saw" (the most urgent
  findings from ADR 0240, a link to every note).
- Learning has three parts in a small segmented row: Papers, Next checks, Objective map (`/growth/<id>/map`).
- Notes: the observations (ADR 0240).
- Reports has two parts: Report card (`/growth/<id>/report`) and Parent report (`/growth/<id>/parent`). The Reports tab says the parent
  report's state in a word ("to approve") so it shows from any tab.
- What used to be tabs keeps its address but is reached from the header or a banner: To check is a banner with a Check button on every
  tab, attendance is a "Present 94%" chip in the header, grade and class is the header's "Edit grade and class", the home assessment stays
  the header's action.
- The header has "Add a note" (the observation door). The council's "Note or photo" waits for a safe photo store; the dialog says so.
- The banner and "Add a note" are on every view, the Objective map, Report card and Parent report included (`child-bar.tsx`, 19 Dec).
  On the Report card the card's own "N of M answers still wait" line is the banner and carries Check, so it says it once.

## Why
Ten tabs grouped by feature; a first-time educator could not tell where to look. Four answers four questions: how is the child, what have
they done and what comes next, what did adults see, what do parents get. Old `?tab=` addresses still open their view, so no link breaks.

## Consequences
Specs that clicked the old tab names click the new tab, then its part. The drawing is `design/wireframes/SO-child-four-tabs.html`.
