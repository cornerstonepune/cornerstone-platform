# ADR 0247: An Evaluation is a kind of paper of its own

Status: accepted (Nimish, 17 Dec 2026 08:48 IST, project chat: "we need to add one assessment type - called 'Evaluation'")
Goal: none — proved by packages/engine/tests/test_evaluation_kind.py
Screens: none (Make an assessment gains a fourth choice; lists and filters gain one word)

## Context
A paper has one kind (`sheet_instance.kind`, `prescription.kind`): class practice, class assessment, home assessment
(`focus`) or a chosen paper (`custom`). Teachers sit the December evaluation on 17 Dec with the new G1-G3 shape, time,
data and length questions and need it named as an Evaluation, not mixed into the weekly class assessments.

## Decision
1. New kind `evaluation`, words "Evaluation". Allowed by both kind checks (migration 20270430090000).
2. It behaves exactly as a class assessment: made by the maker for a class (one paper for all, same skill different
   questions, or each child's own), approved as class papers (`class_papers` right), read, checked, reported and given
   parent notes the same way. Every place that listed `practice, assessment` now lists `evaluation` too.
3. It is offered in Make an assessment as a fourth choice; the Assessments list names and filters it by its kind.

## Rejected
- Mapping "Evaluation" onto `assessment` with a renamed title: the term's evaluation could not be filtered or reported
  apart from the weekly class assessments.
- A term/evaluation calendar or weighting: not asked for; the kind alone is enough for today's papers.
