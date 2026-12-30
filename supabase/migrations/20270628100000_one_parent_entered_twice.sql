-- ADR 0331: a parent entered twice becomes one, and can be made two again. The children file of 7 Dec 2026 spelled some parents' last names in two ways, one a
-- child, so its import made two entries: the first holds the phone (a number is held once), the second none. Such a parent gets each email twice.
--
-- Nothing is merged here. `pii.merge_parent` is run for a pair only after the office has said they are one person.
-- ADDITIVE. Written to run twice.

create table if not exists pii.parent_merge (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenant (id) on delete cascade,
  kept_id uuid not null references public.parent (id) on delete cascade,
  gone_id uuid not null,
  -- the entry as it was, its rows of `parent`, `pii.parent` and `parent_message_send`, and what the kept one took from it: all an undo needs
  gone jsonb not null check (jsonb_typeof(gone) = 'object'),
  merged_by text not null check (btrim(merged_by) <> ''),
  undone_by text check (btrim(undone_by) <> ''),
  undone_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((undone_by is null) = (undone_at is null))
);
create index if not exists parent_merge_kept on pii.parent_merge (kept_id);
create unique index if not exists parent_merge_once on pii.parent_merge (gone_id) where undone_at is null;
comment on table pii.parent_merge is 'A parent who was entered twice and is now one entry: the entry taken away, whole, so it can be put back (ADR 0331)';

-- Two entries of one family become one. The kept one keeps its phone, sign-in link and everything it has, and takes a last name or an email only where it has none.
-- An entry with a phone, or that anything but sent messages hangs on, is a person who uses it: refused, never moved by guess.
create or replace function pii.merge_parent(p_keep uuid, p_gone uuid, p_actor text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare k public.parent; g public.parent; kn pii.parent; gn pii.parent; r record; v_has boolean; v_id uuid;
begin
  if p_keep = p_gone then raise exception 'these are the same entry'; end if;
  perform from public.parent where id in (p_keep, p_gone) order by id for update;
  select * into k from public.parent where id = p_keep;
  select * into g from public.parent where id = p_gone;
  select * into kn from pii.parent where parent_id = p_keep;
  select * into gn from pii.parent where parent_id = p_gone;
  if kn.id is null or gn.id is null then raise exception 'one of the two entries was not found'; end if;
  if k.tenant_id <> g.tenant_id or k.family_id <> g.family_id then raise exception 'the two entries are not of one family'; end if;
  if gn.phone is not null then raise exception 'the entry to take away has a phone of its own'; end if;
  -- every table that names a parent, one added later too
  for r in
    select c.conrelid::regclass as t, a.attname as col from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.parent'::regclass
      and c.conrelid not in ('pii.parent'::regclass, 'public.parent_message_send'::regclass)
  loop
    execute format('select exists (select from %s where %I = $1)', r.t, r.col) into v_has using p_gone;
    if v_has then raise exception 'the entry to take away is used in %', r.t; end if;
  end loop;

  insert into pii.parent_merge (tenant_id, kept_id, gone_id, merged_by, gone) values (k.tenant_id, p_keep, p_gone, p_actor, jsonb_build_object(
    'parent', to_jsonb(g), 'names', to_jsonb(gn),
    'sends', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from parent_message_send s where s.parent_id = p_gone),
    'took_last_name', btrim(kn.last_name) = '' and btrim(gn.last_name) <> '', 'took_email', kn.email is null and gn.email is not null)) returning id into v_id;
  -- a message both were sent is on the kept one already
  delete from parent_message_send s where s.parent_id = p_gone
    and exists (select from parent_message_send x where x.message_id = s.message_id and x.channel = s.channel and x.parent_id = p_keep);
  update parent_message_send set parent_id = p_keep where parent_id = p_gone;
  update pii.parent set last_name = case when btrim(kn.last_name) = '' then gn.last_name else kn.last_name end, email = coalesce(kn.email, gn.email) where parent_id = p_keep;
  delete from public.parent where id = p_gone;
  return v_id;
end $$;

-- The two entries again, as they were. What the kept one was given since stays with it.
create or replace function pii.unmerge_parent(p_merge uuid, p_actor text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m pii.parent_merge; s parent_message_send;
begin
  select * into m from pii.parent_merge where id = p_merge for update;
  if m.id is null then raise exception 'that merge was not found'; end if;
  if m.undone_at is not null then raise exception 'that merge is already undone'; end if;
  insert into public.parent select * from jsonb_populate_record(null::public.parent, m.gone -> 'parent');
  insert into pii.parent select * from jsonb_populate_record(null::pii.parent, m.gone -> 'names');
  for s in select * from jsonb_populate_recordset(null::parent_message_send, m.gone -> 'sends') loop
    update parent_message_send set parent_id = m.gone_id where id = s.id;
    if not found then insert into parent_message_send select s.*; end if;
  end loop;
  -- given back only if nobody has changed it since
  update pii.parent set
    last_name = case when (m.gone ->> 'took_last_name')::boolean and last_name = m.gone #>> '{names,last_name}' then '' else last_name end,
    email = case when (m.gone ->> 'took_email')::boolean and email = m.gone #>> '{names,email}' then null else email end
  where parent_id = m.kept_id;
  update pii.parent_merge set undone_by = p_actor, undone_at = now() where id = p_merge;
end $$;

-- ------------------------------------------------------------------ grants and access: nobody of the website; the engine reads it, so the children file does not
-- bring back an entry that was merged

revoke all on function pii.merge_parent(uuid, uuid, text), pii.unmerge_parent(uuid, text) from public;
revoke all on pii.parent_merge from public;
do $$ declare r text; begin
  foreach r in array array['app_web', 'app_engine', 'anon', 'authenticated'] loop
    if exists (select from pg_roles where rolname = r) then execute format('revoke all on pii.parent_merge from %I', r); end if;
  end loop;
  if exists (select from pg_roles where rolname = 'app_engine') then grant select on pii.parent_merge to app_engine; end if;
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('pii', 'parent_merge', 'staff', 'id', 'staff', 'child_data', null)
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

update data_register set tables = array_append(tables, 'pii.parent_merge') where 'pii.parent' = any (tables) and not 'pii.parent_merge' = any (tables);

select internal.apply_conventions();
