-- The morning register (SO-register, ADR 0166).
--
--   * `register_mark`: one mark a class educator (or the office) makes for one child on one school day: here, away or
--     late, with who and when. Never edited: a change is a new mark, and the newest mark is the child's mark that day.
--     A class with no mark on a day has not taken its register.
--   * "Told": a parent's absence (pii.parent_request, kind 'absence') whose dates cover the day. It is never stored on
--     the mark: the register reads it, so a notice sent after the register still turns "away, not told" into "told".
--   * `register_save`: the one door that writes marks, for the children enrolled in that class that day only. An
--     educator may change today's register only; the office any past day. Never a future day.
--   * `pii.register_day`: a day's register for the given classes (or every class): each enrolled child, their mark,
--     whether a parent told the school, and the parent's words; each child whose notice is read is logged.
--
-- The school's attendance report (`attendance`, CP-42, loaded by `engine load attendance`) is a different source and is
-- not touched: nothing here reads or writes it.
--
-- ADDITIVE ONLY: one table, its append-only trigger, three functions, grants and access rows. Written to run twice.

create table if not exists register_mark (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenant(id) on delete cascade,
  child_id   uuid not null references child(id),
  class_id   uuid not null references school_class(id),
  on_date    date not null,
  mark       text not null check (mark in ('here', 'away', 'late')),
  marked_by  text not null check (btrim(marked_by) <> ''),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now()
);
create index if not exists register_mark_day_idx on register_mark (tenant_id, on_date, class_id);
create index if not exists register_mark_child_idx on register_mark (child_id, on_date);
comment on table register_mark is 'The morning register (ADR 0166): one mark a person makes for a child on a school day. Never edited; the newest mark of a child on a day is that day''s mark. "Told" is read from the parent''s absence notices, never stored here.';

drop trigger if exists register_mark_append_only on register_mark;
create trigger register_mark_append_only before update or delete on register_mark
  for each statement execute function internal.forbid_change();

-- Writes one register: p_marks = [{"child_id": …, "mark": "here" | "away" | "late"}, …]. Every child must be enrolled
-- in p_class on p_on. → the number of marks written.
create or replace function register_save(p_class uuid, p_on date, p_marks jsonb, p_actor text, p_office boolean)
returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t uuid;
  today date;
  n integer;
  stray integer;
begin
  select tenant_id into t from school_class where id = p_class;
  if t is null then
    raise exception 'no such class';
  end if;
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'a register is taken in a person''s name';
  end if;
  today := internal.school_day(t, now());
  if p_on > today then
    raise exception 'a register is taken on the day, never ahead of it';
  end if;
  if p_on < today and not p_office then
    raise exception 'only the office changes the register of a past day';
  end if;
  if jsonb_typeof(p_marks) <> 'array' or jsonb_array_length(p_marks) = 0 then
    raise exception 'a register marks at least one child';
  end if;
  select count(*) into stray from jsonb_array_elements(p_marks) m
  where not exists (select from enrolment e where e.class_id = p_class and e.child_id = (m ->> 'child_id')::uuid
                    and e.from_date <= p_on and (e.to_date is null or e.to_date >= p_on));
  if stray > 0 then
    raise exception '% child(ren) are not in this class on %', stray, p_on;
  end if;
  insert into register_mark (tenant_id, child_id, class_id, on_date, mark, marked_by)
  select t, (m ->> 'child_id')::uuid, p_class, p_on, m ->> 'mark', btrim(p_actor)
  from jsonb_array_elements(p_marks) m;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function register_save(uuid, date, jsonb, text, boolean) from public;

-- A day's register: every child enrolled that day in the classes asked for (null: every class of the school), the
-- child's newest mark (null: not taken), who made it and when, and whether a parent's absence covers the day, with the
-- parent's words. Reading a parent's words is logged against the reader, one row per child.
create or replace function pii.register_day(p_tenant uuid, p_on date, p_classes uuid[], p_actor text)
returns table (class_id uuid, child_id uuid, mark text, marked_by text, marked_at timestamptz, told boolean,
               told_words text, told_from date, told_to date)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  return query
  with kids as (
    select e.class_id, e.child_id from public.enrolment e join public.school_class k on k.id = e.class_id
    where k.tenant_id = p_tenant and e.from_date <= p_on and (e.to_date is null or e.to_date >= p_on)
      and (p_classes is null or e.class_id = any (p_classes))
  ), latest as (
    select distinct on (m.child_id) m.child_id, m.class_id, m.mark, m.marked_by, m.created_at
    from public.register_mark m join kids k on k.child_id = m.child_id and k.class_id = m.class_id
    where m.on_date = p_on order by m.child_id, m.created_at desc, m.id desc
  ), notice as (
    select distinct on (r.child_id) r.child_id, r.body, r.absent_from, r.absent_to
    from pii.parent_request r join kids k on k.child_id = r.child_id
    where r.kind = 'absence' and r.absent_from <= p_on and r.absent_to >= p_on
    order by r.child_id, r.created_at desc
  ), logged as (
    insert into public.access_log (tenant_id, actor, child_id, action)
    select p_tenant, p_actor, n.child_id, 'read_absence_notice' from notice n
  )
  select k.class_id, k.child_id, l.mark, l.marked_by, l.created_at, n.child_id is not null, n.body, n.absent_from,
         n.absent_to
  from kids k left join latest l on l.child_id = k.child_id left join notice n on n.child_id = k.child_id
  order by k.class_id, k.child_id;
end $$;
revoke all on function pii.register_day(uuid, date, uuid[], text) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on register_mark to app_web;
    grant execute on function register_save(uuid, date, jsonb, text, boolean),
      pii.register_day(uuid, date, uuid[], text) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on register_mark to app_engine;
    grant execute on function register_save(uuid, date, jsonb, text, boolean),
      pii.register_day(uuid, date, uuid[], text) to app_engine;
  end if;
end $$;

-- A mark is about a child: the class's staff and the coordinators see it, as attendance (CP-42).
insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'register_mark', 'children', 'child_id', 'child', 'child_data', null)
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

select internal.apply_conventions();
