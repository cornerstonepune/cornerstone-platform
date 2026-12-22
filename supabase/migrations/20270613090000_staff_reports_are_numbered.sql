-- ADR 0289: every report from staff is a numbered ticket in one list (Nimish, 22 Dec 2026: "it's a bug or it's a feature request, right, or a
-- change ... and that gets logged as a ticket ... easier for us to start taking in tickets sequentially").
--
-- `kind` gains `change` (it works, but should be different). `site` says where the report was written: the school's own console, or the
-- practice site where staff try things out (staging, ADR 0250). `number` is the ticket's number, one run of numbers for both sites: the live
-- database gives it, at once for a report written there and when the report is brought over for one from the practice site (bin/sync-reports), so
-- it is null on the practice site until then. `state` is where the ticket stands: GitHub's issue moves it, or a founder does on the list, and `decided_at` is when a founder last did, so the later
-- of the two wins.
-- The words stay as they were written, and so do the site and, once given, the number.
create sequence if not exists staff_note_number;

alter table staff_note
  add column if not exists site text not null default 'live' check (site in ('live', 'practice')),
  add column if not exists number integer unique,
  add column if not exists state text not null default 'received' check (state in ('received', 'takenUp', 'done', 'notNow')),
  add column if not exists decided_at timestamptz;

alter table staff_note drop constraint if exists staff_note_kind_check;
alter table staff_note add constraint staff_note_kind_check check (kind in ('bug', 'change', 'feature', 'question'));

create or replace function internal.staff_note_words_stay() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'a note from staff is kept: it is never removed';
  end if;
  if (new.tenant_id, new.kind, new.doing, new.happened, new.how_often, new.route, new.role, new.classes, new.browser,
      new.reporter, new.created_at, new.site)
     is distinct from
     (old.tenant_id, old.kind, old.doing, old.happened, old.how_often, old.route, old.role, old.classes, old.browser,
      old.reporter, old.created_at, old.site) then
    raise exception 'a note from staff keeps its words: only how its sending went and where it stands may change';
  end if;
  if old.number is not null and new.number is distinct from old.number then
    raise exception 'a ticket keeps its number';
  end if;
  return new;
end $$;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant usage on sequence staff_note_number to app_web;
    grant update (state, decided_at) on staff_note to app_web;
  end if;
end $$;

-- people trying the site out send more than five reports in an hour
update config set value = '30' where key = 'feedback.max_per_hour';

select internal.apply_conventions();
