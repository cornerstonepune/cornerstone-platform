# Handoff — do marked answers keep their level?

Date: 2026-12-10. Nimish 04:10 UTC disputes that old-paper questions have no level.
Done: `curriculum counts` → answers_to_objectives now also prints, per grade: old_papers, level_on_question
(item.difficulty), level_on_paper (sheet_template.difficulty), paper_level_word_only, no_level. Read-only.
Next: run curriculum_counts on live; if levels sit on the paper but not the question, make the objective states read
coalesce(item.difficulty, paper's difficulty).
