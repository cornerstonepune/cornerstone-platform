-- The curriculum engine's spine (ADR 0195): units, lessons and the link from a kind of question to its objective.
--
--   * `curriculum_unit`: ordered objectives of one subject and grade under one big idea, with the task that ends it. Made by a
--     step of the chain, checked by another, signed at gate G1 by the subject's named signer.
--   * `learning_objective.unit_code` / `unit_ord`: an objective's one unit and its place in it (one home, ADR 0195 item 2).
--     `learning_objective.unit` stays the source's own heading.
--   * `lesson`: one lesson of a unit, always Engage → Understand → Connect (ADR 0195 item 6, goalpost A2). Signed at gate G2 by
--     an educator, then countersigned by the subject's signer. `as_made` keeps the parts as the step wrote them, so the share of
--     words a person changed is counted by code (goalpost B4).
--   * `question_objective`: the questions of one skill set and one template lead to one objective (ADR 0195 item 3).
--
-- Goalpost A5: none of the three can be `live` without a maker, a checker that is not the maker, and a signer (a lesson also a
-- countersigner). Held by CHECK, so no door can skip it.
--
-- ADDITIVE ONLY: three tables, two nullable columns. Nothing existing changes. Written to run twice.

create table if not exists curriculum_unit (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  code        text not null check (btrim(code) <> ''),
  subject_code text not null check (btrim(subject_code) <> ''),
  grade       text not null check (btrim(grade) <> ''),
  ord         integer not null check (ord >= 1),
  title       text not null check (btrim(title) <> ''),
  big_idea    text not null default '',
  end_task    text not null default '',
  weeks       integer check (weeks is null or weeks between 1 and 12),
  status      text not null default 'draft' check (status in ('draft', 'checked', 'signed', 'live', 'sent_back', 'retired')),
  made_by     text not null check (btrim(made_by) <> ''),
  checked_by  text,
  signed_by   uuid references staff(id),
  signed_at   timestamptz,
  note        text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, code),
  check (checked_by is null or (btrim(checked_by) <> '' and lower(btrim(checked_by)) <> lower(btrim(made_by)))),
  check ((signed_by is null) = (signed_at is null)),
  constraint curriculum_unit_live_is_signed check (
    status not in ('signed', 'live') or (checked_by is not null and signed_by is not null))
);
comment on table curriculum_unit is 'Ordered objectives of one subject and grade under one big idea (ADR 0195). Live only when made, checked by another and signed at G1 by the subject''s named signer.';

alter table learning_objective add column if not exists unit_code text;
alter table learning_objective add column if not exists unit_ord integer check (unit_ord is null or unit_ord >= 1);
do $$ begin
  if not exists (select from pg_constraint where conname = 'learning_objective_unit_fk') then
    alter table learning_objective add constraint learning_objective_unit_fk
      foreign key (tenant_id, unit_code) references curriculum_unit(tenant_id, code);
  end if;
  if not exists (select from pg_constraint where conname = 'learning_objective_unit_place') then
    alter table learning_objective add constraint learning_objective_unit_place
      check ((unit_code is null) = (unit_ord is null));
  end if;
end $$;
create unique index if not exists learning_objective_unit_ord_idx
  on learning_objective (tenant_id, unit_code, unit_ord) where unit_code is not null;
comment on column learning_objective.unit_code is 'The objective''s one unit (ADR 0195 item 2); `unit` is the source''s own heading.';

create table if not exists lesson (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenant(id) on delete cascade,
  code            text not null check (btrim(code) <> ''),
  unit_code       text not null,
  lo_code         text not null,
  ord             integer not null check (ord >= 1),
  title           text not null check (btrim(title) <> ''),
  outcome         text not null check (btrim(outcome) <> ''),
  prior_knowledge text not null default '',
  keywords        text[] not null default '{}',
  engage_kind     text not null check (engage_kind in ('game', 'activity', 'story', 'real_task')),
  engage          jsonb not null,
  understand      jsonb not null,
  connect         jsonb not null,
  misconception   text not null default '',
  response        text not null default '',
  materials       text[] not null default '{}',
  minutes         integer not null check (minutes between 10 and 120),
  session_id      uuid references session(id),
  as_made         jsonb not null,
  status          text not null default 'draft' check (status in ('draft', 'checked', 'signed', 'live', 'sent_back', 'retired')),
  made_by         text not null check (btrim(made_by) <> ''),
  checked_by      text,
  signed_by       uuid references staff(id),
  signed_at       timestamptz,
  countersigned_by uuid references staff(id),
  countersigned_at timestamptz,
  taught          boolean,
  taught_at       timestamptz,
  note            text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (tenant_id, code),
  foreign key (tenant_id, unit_code) references curriculum_unit(tenant_id, code),
  foreign key (tenant_id, lo_code) references learning_objective(tenant_id, code),
  -- A2: three parts in a fixed order, each with at least one step; Engage 3-5 minutes and never a book page.
  constraint lesson_parts check (
    jsonb_typeof(engage -> 'steps') = 'array' and jsonb_array_length(engage -> 'steps') >= 1
    and jsonb_typeof(understand -> 'steps') = 'array' and jsonb_array_length(understand -> 'steps') >= 1
    and jsonb_typeof(connect -> 'steps') = 'array' and jsonb_array_length(connect -> 'steps') >= 1),
  constraint lesson_engage_not_book check (
    not jsonb_path_exists(engage, '$.**.book_page')
    and case when jsonb_typeof(engage -> 'minutes') = 'number' then (engage ->> 'minutes')::numeric between 3 and 5
             else false end),
  constraint lesson_understand_not_book check (
    not jsonb_path_exists(understand, '$.**.book_page')),
  check (checked_by is null or (btrim(checked_by) <> '' and lower(btrim(checked_by)) <> lower(btrim(made_by)))),
  check ((signed_by is null) = (signed_at is null)),
  check ((countersigned_by is null) = (countersigned_at is null)),
  check (countersigned_by is null or (signed_by is not null and countersigned_by <> signed_by)),
  check ((taught is null) = (taught_at is null)),
  -- A5
  constraint lesson_live_is_signed check (
    status not in ('signed', 'live') or (checked_by is not null and signed_by is not null))
  ,
  constraint lesson_live_is_countersigned check (status <> 'live' or countersigned_by is not null)
);
create index if not exists lesson_unit_idx on lesson (tenant_id, unit_code, ord);
comment on table lesson is 'One lesson of a unit, Engage → Understand → Connect (ADR 0195). Live only when made, checked by another, signed by an educator and countersigned by the subject''s signer. as_made: the three parts as the step wrote them.';

create table if not exists question_objective (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenant(id) on delete cascade,
  skill_set_code text not null check (btrim(skill_set_code) <> ''),
  template       text not null check (btrim(template) <> ''),
  lo_code        text not null,
  reason         text not null default '',
  status         text not null default 'draft' check (status in ('draft', 'checked', 'signed', 'live', 'sent_back', 'retired')),
  made_by        text not null check (btrim(made_by) <> ''),
  checked_by     text,
  signed_by      uuid references staff(id),
  signed_at      timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  foreign key (tenant_id, lo_code) references learning_objective(tenant_id, code),
  check (checked_by is null or (btrim(checked_by) <> '' and lower(btrim(checked_by)) <> lower(btrim(made_by)))),
  check ((signed_by is null) = (signed_at is null)),
  constraint question_objective_live_is_signed check (
    status not in ('signed', 'live') or (checked_by is not null and signed_by is not null))
);
-- One kind of question leads to one objective: at most one row not retired or sent back.
create unique index if not exists question_objective_one_idx
  on question_objective (tenant_id, skill_set_code, template) where status not in ('retired', 'sent_back');
comment on table question_objective is 'The questions of one skill set and one template lead to one objective (ADR 0195 item 3). A question is shown under an objective only through a live row.';

-- Each active question with its objective, through its kind's live link. A question with no live link has none.
create or replace view item_objective with (security_invoker = true) as
  select i.tenant_id, i.id as item_id, i.skill_set_code, i.template, i.difficulty, q.lo_code
  from item i
  join question_objective q
    on q.tenant_id = i.tenant_id and q.skill_set_code = i.skill_set_code and q.template = i.template and q.status = 'live'
  where i.status = 'active';
comment on view item_objective is 'Each question with its objective through its kind''s live link (ADR 0195 item 3).';

-- The curriculum is the school's, not a child's: school-wide, read and written by the engine and the staff's pages.
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'curriculum_unit', null, null, null, 'school_wide', 'the curriculum''s units, the school''s own'),
  ('public', 'lesson', null, null, null, 'school_wide', 'the curriculum''s lessons, the school''s own'),
  ('public', 'question_objective', null, null, null, 'school_wide', 'which objective each kind of question leads to')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
