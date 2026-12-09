# ADR 0197: a child's knowledge graph is every answer under its objective, over time

Date: 2026-12-09. Status: accepted for build (Nimish, 9 Dec 2026, through the coordinator: "develop how the child level
knowledge graph - overall report across assessments come out to be, make sure none of this codebase is bandaid";
the thread may build before he approves the drawing; he reviews after).
Goal: none yet — proved by the hidden test of the state rule (`tests/holdout/test_objective_state_hidden.py`) and the page
test of SO-child-map, both written in the build tickets; live check once the curriculum thread's remap (step R, ADR 0195)
is on live: every confirmed G2 maths answer is counted under exactly one objective.
Builds on ADR 0195 (the spine: objective, unit, question → objective), 0127 (edges between objectives), 0182 and 0196
(the assessment note, signed). Split with the thread "Build the curriculum engine on maths", agreed 9 Dec 07:06 UTC.

## Context

Today a child's evidence is judged per engine skill (`child_skill_state`, rebuilt from `evidence_event` by
`graph_level_window` and the one state rule `graph_state_of`). A skill holds several objectives: 73 of 410 Grade 1–4 maths
objectives share one. A report per assessment (ADR 0182) sees one paper. Nothing says, across every paper a child has
written, where the child stands on each thing the school teaches, how that changed, and what comes next. Parents get
nothing across assessments.

The curriculum thread is linking every question to one objective (`question_objective`, ADR 0195). It is adding one view,
`evidence_objective`, that resolves every confirmed answer to its objective through the live link, whatever the question's
status is now. That way a child's past answers keep counting (its goal A7).

## Decision

1. **Nodes are the school's objectives, never a new list.** A node is a `learning_objective`, with its one unit
   (`unit_code`, `unit_ord`) and its order in the unit (`ord`). The graph is the curriculum's own, so the school edits it in
   one place.
2. **Edges are the curriculum's "before" links, shown only when signed** (ADR 0127). Until signed edges exist, the order
   between objectives is the unit order. Nothing invents a prerequisite. The 282 proposed `skill_prerequisite` rows are
   skill-level and unconfirmed, and are not shown.
3. **Evidence reaches a node only through `evidence_objective`.** That is the curriculum thread's one join, and this
   decision adds no second one. An answer whose question kind has no live link counts nowhere and is reported as
   "not yet linked", never guessed.
4. **A node's state is the existing state rule, applied per objective.** `graph_level_window` gains a third scope,
   `objective`, beside `skill` and `set`, keyed on the objective's code and level. `graph_objective_states(child)`
   returns, per child, objective and level:
   - the state from `graph_state_of`, using the same seeded `state.*` and `next_sheet.*` numbers;
   - `n_answers` (every answer ever, for the curriculum thread's D2) and `n_events` (the window);
   - `first_seen`, `last_seen`, and the repeating mistake.

   It is derived data (Ring B): a function read on demand, never written by a person or a model, rebuilt from the
   answers at any time. A state with no answer is "not seen", never filled.
5. **Over time is a fact, not a chart guess.** For each objective, the page shows each assessment in date order: its
   level, right or wrong per answer, the named mistake, and the state after it (the rule run on the answers up to that
   date). The trajectory is the list of those states.
6. **What comes next is code.** The next objective is the first one in unit order (or by signed before-edge) that is
   not secure and whose before-objectives are secure. Ties go to the earlier unit. A model never picks it.
7. **One child page, one class page.** The child's map lives on the child's page, `/growth/[id]`, as a "Map" view: units
   as rows, objectives as cells in the school's state colours, each cell showing its answer count, and the cell opening
   its answers over time. The class page per objective is the curriculum thread's D3, and it reads the same function.
   Drawing: `design/wireframes/SO-child-map.html`.
8. **The parent's term report is written from the graph's facts and signed like the note** (ADR 0196):
   - Facts are computed: per unit, where the child is, the strong objectives, the next objectives, and repeated mistakes
     with the child's own example.
   - A model writes only the words, held to those facts by the same checks (`note_words.py`).
   - An educator reads it and signs it, one child at a time, and the database refuses anything else (the same trigger
     rule, extended to a term key).
   - Language follows Nimish's report rules: development wording, green and amber only, one at-home example, no class
     activity the facts do not give.
9. **Re-mapping regenerates, it never overwrites.**
   - When the curriculum thread's remap (R) lands, nothing that was written is changed. States are recomputed, because
     they are derived.
   - Assessment notes gain each part's objectives in their facts, so every unsigned note goes out of date and is written
     again through "Write the missing notes".
   - A signed note stays as signed, with its version.
   - The curriculum thread tells this thread when R is on live.

## Order of build (each its own PR, tests in the same PR)

1. The `objective` scope, `graph_objective_states`, hidden test of the rule (no answer → not seen; same answers → same
   state as the skill rule on a one-objective skill).
2. Assessment note facts carry objectives; the out-of-date rewrite after R.
3. SO-child-map drawing, then the Map view on `/growth/[id]`.
4. The term report: facts, prompt (eval before active), signed per ADR 0196, shown to staff; shown to parents only on
   Nimish's go.

## Consequences

- One state rule for skills and objectives. If the school changes a threshold, both move together.
- A child's map is only as good as the links. Unlinked answers are counted and shown as a gap, never hidden.
- Cost: no model call to build the graph. Only the term report's words cost money, once per child per term.
