-- The assessment note (ADR 0182): a note for a parent on one child's assessment, written by the parent report's machinery
-- from that assessment's facts alone. It is a `parent_note` row that names its assessment (`paper_assessment.assessment_key`,
-- kind~class~week~set); a row with none is the whole-child parent report (goals/w4c-parent-report.yaml), as every row is today.
-- Edits and rewrites are new rows, the newest is the note; approval and sending are unchanged (one approval list,
-- 20261208090000). ADDITIVE ONLY. Written to run twice.

alter table parent_note add column if not exists assessment_key text;
comment on column parent_note.assessment_key is
  'The assessment this note is about (paper_assessment.assessment_key, ADR 0182); null is the whole-child parent report.';
create index if not exists parent_note_assessment_idx on parent_note (child_id, assessment_key, created_at desc)
  where assessment_key is not null;
