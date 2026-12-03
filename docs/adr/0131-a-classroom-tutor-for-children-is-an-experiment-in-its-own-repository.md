# 0131 — A classroom tutor that children use is an experiment in its own repository, not part of this platform

Date: 2026-12-03. Status: decided by Nimish (2 Dec 2026: "if we develop this, let's develop this as an experiment. So we develop it as a
separate repo within Cornerstone"). The product shape inside that experiment is proposed, not agreed.
Goal: none — the work lives in a separate repository that does not exist yet; its goals are written there.

## Context
Nimish asked for an independent view of the open-source DeepTutor project (and a Socratic tutoring skill) as the base of a product children
use in class for personalised learning. This platform's PROJECT.md lists "adaptive tutor" and "show a level to a child" under Will NOT do (v1),
and its users are staff, not children.

## Decision
1. The tutor is built, if at all, as an experiment in a **separate Cornerstone repository**, put on the loop with `/loop:init` and its own ADRs.
   PROJECT.md here does not change; v1 still excludes an adaptive tutor.
2. It may read from this platform (the week's topic, each child's skill picture, checked questions with their misconception answers) but never
   writes to this platform's database. Children's names stay in `pii`; the experiment gets aliases.
3. What children do on a tablet comes back, if ever, as its own labelled signal ("practised on tablet, with hints"), never mixed with paper
   evidence. Paper assessment stays the measure of whether the experiment works.

## Proposed, waiting for Nimish
- Phase 1 (3 Dec): no screens designed from scratch. Children and educators use an existing open-source learning app (Kolibri, with Khan
  Academy's Perseus question player); we load our questions, step-by-step hints and a message per predicted wrong answer (from `item.responses`
  misconceptions). AI drafts hints for educators to approve; no AI talks to a child. Phase 2: a DeepTutor-based buddy, only if Phase 1 moves
  paper results.
- First pilot: Grade 3, subtraction with exchange (template `SUB.2D2D.REG1`), one class against a comparison class.
- Product page (private): https://claude.ai/artifact/HKAr929LBgSB8pHcvFpT7t

## Consequences
- No ticket in this repository for the tutor. Work starts when Nimish says go and the new repository exists.
