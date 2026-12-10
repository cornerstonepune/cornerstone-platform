---
name: question-objective
version: 2
sheet: {subject: NUM, version: 1}  # the subject sheet the shared rows are made from (#1394)
mode: choose
writer_model: claude-haiku-4-5
validator_model: claude-opus-5-5
active: true
max_choices: 1
sources:
  - one kind of question (a skill set and one template), its words from the school's question types and two of its questions as printed
  - the grade's learning objectives under the kind's registry skills, shortlisted by code (the engine skill's registry links, then the objectives under those registry skills, the same grade, not retired)
  - the links code makes when the shortlist holds one objective, kept as the gold cases
---
# Question objective

Every question of one skill set and one template is made by one rule, so one link says which objective all of them count
towards (ADR 0195 item 3). This standard picks that objective from the shortlist code gives. A separate checker reads the
pick without the reason, and the subject's signer approves it at gate G1 before any question is shown under it.

{{sheet}}
