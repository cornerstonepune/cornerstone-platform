-- School-OS slice F1, the family record (M8; docs/loop/notes/school-os.md §2; ADRs 0142, 0143).
--
--   * `family`: a household. It is formed by the import from the parents' mobile numbers (ADR 0143: any parent's
--     number, not only the first's, so brothers and sisters listed with their parents in a different order are one family).
--   * `parent`: belongs to one family; their name, email and phone are `pii.parent` and nowhere else. `message_consent` is
--     false until a parent says yes; nothing is sent to anyone by this slice.
--   * `family_child`: a child's one family. The child is the existing `child` row (its id kept); the primary key is the
--     child, so a child belongs to at most one family by construction.
--   * `programme_word`: the seeded words of the children file's "Programs" text (one text holds a grade, a campus and
--     daycare, comma separated). Each word is a grade at a campus, or daycare. A word not here sends the child to the
--     exceptions list. The (grade, campus) pairs here are also what the school offers: next year's programme is the next
--     grade up at the same campus if it is offered there, else at the one campus that offers it.
--   * `year_programme`: a child's programme for one school year: grade, campus, daycare, joining date, new or continuing,
--     and who set it (the file, the rule, or the office with a note).
--   * `pii.family_exception`: the exceptions list: a child the rule cannot place, with the reason. It is in `pii` because
--     a child the import could not make (daycare only, a programme it does not know) is known only by name and row.
--   * Access: the kind `staff`, reached in full only by the 'everything' group, who see Setup's names today. An educator
--     sees no row of any table here (see the access rows at the end).
--
-- ADDITIVE ONLY: seven new tables, their seeded words and their access rows. No existing
-- table is altered and no existing row changed. Written to run twice.

create table if not exists family (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists family_tenant_idx on family (tenant_id);

create table if not exists parent (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenant(id) on delete cascade,
  family_id       uuid not null references family(id),
  relation        text not null default '',             -- Father, Mother, Guardian: as the file says
  message_consent boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists parent_family_idx on parent (family_id);

create table if not exists pii.parent (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenant(id) on delete cascade,
  parent_id  uuid not null references public.parent(id) on delete cascade,
  first_name text not null check (btrim(first_name) <> ''),
  last_name  text not null default '',
  email      text check (email is null or (email = lower(btrim(email)) and email like '%_@_%._%')),
  phone      text check (phone is null or phone ~ '^[0-9]{10}$'),  -- ten digits, as the file holds them
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, parent_id)
);
-- a number is one parent's: the import finds a family by it
create unique index if not exists pii_parent_phone_idx on pii.parent (tenant_id, phone) where phone is not null;

create table if not exists family_child (
  child_id   uuid primary key references child(id),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  family_id  uuid not null references family(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists family_child_family_idx on family_child (family_id);

create table if not exists programme_word (
  tenant_id  uuid not null references tenant(id) on delete cascade,
  word       text not null check (btrim(word) = word and word <> ''),
  grade_code text,
  campus_id  uuid references campus(id) on delete cascade,  -- a word goes with its campus
  daycare    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, word),
  foreign key (tenant_id, grade_code) references grade (tenant_id, code),
  -- a word is a grade at a campus, or daycare: never both, never neither
  check ((grade_code is not null and campus_id is not null and not daycare) or (grade_code is null and daycare))
);

create table if not exists year_programme (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenant(id) on delete cascade,
  child_id         uuid not null references child(id),
  academic_year_id uuid not null references academic_year(id),
  grade_code       text not null,
  campus_id        uuid not null references campus(id),
  daycare          boolean not null default false,
  joined_on        date,
  intake           text not null check (intake in ('new', 'continuing')),
  set_by           text not null check (set_by in ('file', 'rule', 'office')),
  note             text,
  recorded_by      text not null check (btrim(recorded_by) <> ''),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (tenant_id, grade_code) references grade (tenant_id, code),
  unique (child_id, academic_year_id),
  -- the office's correction always says why
  check (set_by <> 'office' or btrim(coalesce(note, '')) <> '')
);
create index if not exists year_programme_year_idx on year_programme (academic_year_id);

create table if not exists pii.family_exception (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenant(id) on delete cascade,
  family_id      uuid references public.family(id),
  child_id       uuid references public.child(id),
  source_row     integer,                -- the row of the children file, for the office to find it
  first_name     text not null default '',
  last_name      text not null default '',
  programme_text text not null default '',
  reason         text not null check (reason in ('daycare_only', 'top_grade', 'unknown_programme', 'two_grades',
                                                 'no_campus', 'name_matches_two', 'not_in_file')),
  resolved_at    timestamptz,
  resolved_by    text,
  resolved_note  text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((resolved_at is null) = (resolved_by is null)),
  check (resolved_at is null or btrim(coalesce(resolved_note, '')) <> '')
);
create index if not exists family_exception_open_idx on pii.family_exception (tenant_id) where resolved_at is null;

-- The words of the children file (6 Dec 2026: 29 spellings, all made of these). "Grade 5" is offered from 2027-28
-- (ADR 0141 item 10). Campuses as GLOSSARY: Neev PG–K1, Gurukul Nursery–G5; a word with no campus is the one campus
-- that has the grade (Playgroup at Neev; K2 and the grades at Gurukul). Daycare is daycare, whichever campus.
create or replace function internal.family_vocabulary(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into programme_word (tenant_id, word, grade_code, campus_id, daycare)
  select p_tenant, v.word, v.grade, c.id, v.daycare
  from (values
    ('Playgroup', 'PG', 'Neev', false),
    ('Nursery (Neev)', 'N', 'Neev', false),
    ('Nursery (Gurukul)', 'N', 'Gurukul', false),
    ('K1 (Neev)', 'K1', 'Neev', false),
    ('K1 (Gurukul)', 'K1', 'Gurukul', false),
    ('K2', 'K2', 'Gurukul', false),
    ('Grade 1', 'G1', 'Gurukul', false),
    ('Grade 2', 'G2', 'Gurukul', false),
    ('Grade 3', 'G3', 'Gurukul', false),
    ('Grade 4', 'G4', 'Gurukul', false),
    ('Grade 5', 'G5', 'Gurukul', false),
    ('Daycare', null, null, true),
    ('Daycare Gurukul', null, null, true)
  ) v (word, grade, campus, daycare)
  left join campus c on c.tenant_id = p_tenant and c.name = v.campus
  where v.campus is null or c.id is not null
  on conflict (tenant_id, word) do nothing;
end $$;

create or replace function internal.family_vocabulary_on_new_school() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform internal.family_vocabulary(new.id);
  return new;
end $$;

-- after the campuses are made (same-event triggers fire in name order)
drop trigger if exists zz_family_vocabulary on tenant;
create trigger zz_family_vocabulary after insert on tenant
  for each row execute function internal.family_vocabulary_on_new_school();

select internal.family_vocabulary(id) from tenant;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select, insert, update on family, parent, family_child, year_programme, programme_word to app_engine;
    grant select, insert, update on pii.parent to app_engine;
    grant select, insert, update, delete on pii.family_exception to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on family, parent, family_child, programme_word, pii.parent to app_web;
    grant select, update on year_programme, pii.family_exception to app_web;
  end if;
end $$;

-- The kind `staff`, as Setup's names (`namesMayShow`): the 'everything' group reaches all of it. A group with 'own' of
-- staff is compared on a column that is never a staff id (key type `staff`), so it sees no row: an educator sees nothing
-- here. (Not `child`: that would open a family to the educators of the child's class. A new kind would alter
-- access_reach's word list, an existing table, ADR 0143.)
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'family', 'staff', 'id', 'staff', 'child_data', null),
  ('public', 'parent', 'staff', 'id', 'staff', 'child_data', null),
  ('pii', 'parent', 'staff', 'parent_id', 'staff', 'child_data', null),
  ('public', 'family_child', 'staff', 'family_id', 'staff', 'child_data', null),
  ('public', 'year_programme', 'staff', 'id', 'staff', 'child_data', null),
  ('pii', 'family_exception', 'staff', 'id', 'staff', 'child_data', null),
  ('public', 'programme_word', null, null, null, 'school_wide', 'the seeded words of a programme text')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
