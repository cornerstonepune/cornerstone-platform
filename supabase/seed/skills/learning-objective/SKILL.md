---
name: learning-objective
version: 5
sheet: {subject: NUM, version: 1}  # the subject sheet the shared rows are made from (#1394)
mode: write
writer_model: claude-sonnet-5-5
validator_model: claude-opus-5-5
active: false
sources:
  - the framework statements given (NCF-SE, NCERT learning outcomes, Cambridge), by their codes
  - the sibling objectives of the same topic and grade, as "sibling:<code>"
  - the school's own syllabus line, as "school-syllabus"
replaces:
  purposes: [crosswalk_draft, k2_page_draft]
  eval: null
---
# Learning objective

A learning objective (LO) says one thing a child does that an educator can see or hear. It is the atom of the curriculum:
every question answered, rubric mark and note lands on exactly one LO. This standard writes one LO, or rewrites an LO that
is not yet one (a heading, a list of texts, a topic name, or a purpose such as "Encourages creativity").

{{sheet}}
