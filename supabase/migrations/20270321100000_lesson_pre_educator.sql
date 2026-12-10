-- ADR 0195 amended 9 Dec 2026 (Nimish, 23:05 IST): until educators sign on the portal, the maths signer alone may make a lesson
-- live, and the lesson says so. `pre_educator` marks every such lesson; when config `curriculum.lesson.single_signer_until_educators`
-- is switched off, these lessons go back to their educators for the G2 signature (the flag is the only door that sets it).
-- A5 still holds: a live lesson has a maker, a checker who is not the maker and a signer; it is countersigned by a second person
-- OR marked pre-educator, and a pre-educator lesson names no countersigner. ADDITIVE: one column, one CHECK replaced, run twice.

alter table lesson add column if not exists pre_educator boolean not null default false;
alter table lesson drop constraint if exists lesson_live_is_countersigned;
alter table lesson add constraint lesson_live_is_countersigned
  check (status <> 'live' or countersigned_by is not null or pre_educator);
do $$ begin
  if not exists (select from pg_constraint where conname = 'lesson_pre_educator_is_signed') then
    alter table lesson add constraint lesson_pre_educator_is_signed
      check (not pre_educator or (signed_by is not null and countersigned_by is null));
  end if;
end $$;
comment on column lesson.pre_educator is 'Made live by the subject''s signer alone, before educators sign on the portal (ADR 0195, 9 Dec 2026 amendment). An educator still signs it once the exception is switched off.';
