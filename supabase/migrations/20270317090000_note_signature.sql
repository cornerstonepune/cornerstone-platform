-- An assessment note is signed, one at a time, on the exact words read (ADR 0196, superseding ADR 0182's one-tap
-- "approve all"). Nimish, 9 Dec 2026: "the educator can never bulk approve parent reports; the interface should force
-- them to open the report and explicitly approve there, like a digital signature ... a proper validation mechanism."
--
-- The signature is the row: who (`approved_by`, as before), when (`approved_at`, the database's clock, never the
-- caller's), and which words (`approved_sha`, sha256 of `body` as stored: the caller must send the hash of the words
-- its page showed, so a note changed under an open page is refused). Each edit is already its own row (ADR 0182), so
-- the row is the version. The database refuses:
--   * a note inserted already signed;
--   * a signature whose hash is not the note's words, or on a note that is not the child's newest for the assessment;
--   * a second signature in the same transaction (one note, one signature: no loop or statement approves a class);
--   * any change to a signed note (a change is a new, unsigned note).
-- The whole-child report (assessment_key null) keeps its own rules (two approvals per line before sending, cp19).
-- ADDITIVE ONLY. Written to run twice.

alter table parent_note add column if not exists approved_at timestamptz;
alter table parent_note add column if not exists approved_sha text;
comment on column parent_note.approved_at is
  'When an educator signed this assessment note (the database clock, ADR 0196); null until signed.';
comment on column parent_note.approved_sha is
  'sha256 (hex) of body as the educator read it when signing (ADR 0196); the signature is on these exact words.';

-- a note approved before signatures existed is signed as it stands, so the rules below hold for every row
-- (none on live on 9 Dec 2026: the writer was never switched on)
update parent_note set approved_at = coalesce(approved_at, updated_at),
                       approved_sha = coalesce(approved_sha, encode(sha256(convert_to(body, 'UTF8')), 'hex'))
where assessment_key is not null and approved_by is not null and (approved_at is null or approved_sha is null);

create or replace function internal.assessment_note_signed() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if coalesce(new.assessment_key, case when tg_op = 'UPDATE' then old.assessment_key end) is null then
    return new;  -- the whole-child report: not this rule's
  end if;
  if tg_op = 'INSERT' then
    if new.approved_by is not null or new.approved_at is not null or new.approved_sha is not null then
      raise exception 'an assessment note is signed after it is written, by an educator who read it'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if old.approved_by is not null then
    if row(new.approved_by, new.approved_at, new.approved_sha, new.body, new.child_id, new.assessment_key, new.week,
           new.prompt_version, new.created_at)
       is distinct from row(old.approved_by, old.approved_at, old.approved_sha, old.body, old.child_id,
                            old.assessment_key, old.week, old.prompt_version, old.created_at) then
      raise exception 'a signed note is never changed: write a new one, which needs its own signature'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.approved_by is null then
    if new.approved_at is not null or new.approved_sha is not null then
      raise exception 'a note is signed with a name' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  -- the signature itself
  if btrim(new.approved_by) = '' then
    raise exception 'a note is signed with a name' using errcode = 'check_violation';
  end if;
  if new.body is distinct from old.body or new.assessment_key is distinct from old.assessment_key
     or new.child_id is distinct from old.child_id then
    raise exception 'a note is signed as it was written, not changed in the signing' using errcode = 'check_violation';
  end if;
  if new.approved_sha is distinct from encode(sha256(convert_to(new.body, 'UTF8')), 'hex') then
    raise exception 'the note changed since it was read: read it again before signing' using errcode = 'check_violation';
  end if;
  if exists (select 1 from parent_note n where n.child_id = new.child_id and n.assessment_key = new.assessment_key
             and n.created_at > old.created_at) then
    raise exception 'a newer note has replaced this one: read and sign that one' using errcode = 'check_violation';
  end if;
  if coalesce(current_setting('app.note_signed', true), '') <> '' then
    raise exception 'one note is signed at a time, each read and signed by itself' using errcode = 'check_violation';
  end if;
  perform set_config('app.note_signed', new.id::text, true);
  new.approved_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists assessment_note_signed on parent_note;
create trigger assessment_note_signed before insert or update on parent_note
  for each row execute function internal.assessment_note_signed();

do $$
begin
  if not exists (select from information_schema.columns where table_schema = 'public' and table_name = 'parent_note'
                 and column_name = 'approved_sha') then
    raise exception 'note signature: parent_note.approved_sha was not added';
  end if;
  if exists (select 1 from parent_note where assessment_key is not null and approved_by is not null
             and (approved_at is null or approved_sha is null)) then
    raise exception 'note signature: a signed note has no time or words';
  end if;
end $$;
