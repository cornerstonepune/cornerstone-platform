-- ADR 0242: a note from staff may carry one screenshot (Nimish, 16 Dec 2026: "an educator or anyone else can just take a
-- screenshot of issue, describe their expectation/error and share it with us which should create an issue in github").
--
-- The repository is public, so the picture never goes to GitHub: a screen of this site shows children's names, fees and
-- phone numbers. It is kept here, one row per note, and the issue says only that there is one and where School setup
-- opens it (/feedback/shot/<note>). Append-only like the note's words: the site adds a picture and never changes or
-- removes one. At most 3 MB; the form shrinks a picture to a JPEG well under that before it is sent.
create table if not exists staff_note_shot (
  note_id    uuid primary key references staff_note(id) on delete cascade,
  tenant_id  uuid not null references tenant(id) on delete cascade,
  type       text not null check (type in ('image/png', 'image/jpeg', 'image/webp')),
  bytes      bytea not null check (octet_length(bytes) between 1 and 3145728),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function internal.staff_note_shot_stays() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'a screenshot sent with a note is kept as it was sent' using errcode = '42501';
end $$;

drop trigger if exists staff_note_shot_stays on staff_note_shot;
create trigger staff_note_shot_stays before update or delete on staff_note_shot
  for each row execute function internal.staff_note_shot_stays();

revoke all on staff_note_shot from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    -- the site adds a picture and reads one (the route lets only School setup open it); it never changes one
    revoke update, delete, truncate on staff_note_shot from app_web;
    grant select, insert on staff_note_shot to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    revoke insert, update, delete, truncate on staff_note_shot from app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on staff_note_shot from anon;
  end if;
  if exists (select from pg_roles where rolname = 'authenticated') then
    revoke all on staff_note_shot from authenticated;
  end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'staff_note_shot', null, null, null, 'school_wide', 'a screenshot a member of staff sent with a note about the tool: it may show what their screen showed, so the site opens it only for School setup (the route /feedback/shot/<note>), and it never goes to GitHub')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
