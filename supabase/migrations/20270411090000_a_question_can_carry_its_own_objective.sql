-- A question can carry its own objective (ADR 0224). Until now an answer reached an objective only through its question's
-- KIND (`question_objective`: one skill set and template, or a legacy question's skill and 'legacy', to one objective).
-- On live 13 Dec that put 2,636 maths answers from 40 kinds on 23 objectives, and some kinds were plainly wrong: 175
-- written 2-digit sums under "adds in their head by bridging", old-paper "write 236 in expanded form" under an estimating
-- skill. A question's own numbers and words say more than its kind.
--
--   * `item_objective_tag`: one question to one objective, made by a rule that reads the question (code), signed by the
--     subject's signer before it counts (A5: no live row without a signer). Undone by retiring it, never deleted.
--   * The three readers (`item_objective`, `evidence_objective`, `graph_level_window`'s objective arm) take the question's
--     own live tag first and the kind's live link second.
--
-- Additive: one table; two views and one function re-read with a coalesce. Written to run twice. Undo: retire the tags.

create table if not exists item_objective_tag (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  item_id     uuid not null references item(id) on delete cascade,
  lo_code     text not null,
  rule        text not null check (btrim(rule) <> ''),   -- the rule that read the question, in words
  status      text not null default 'proposed' check (status in ('proposed', 'live', 'retired')),
  run_id      uuid not null references flow_run(id),
  made_by     text not null check (btrim(made_by) <> ''),
  signed_by   uuid references staff(id),
  signed_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (tenant_id, lo_code) references learning_objective(tenant_id, code) on update cascade,
  check ((signed_by is null) = (signed_at is null)),
  constraint item_objective_tag_live_is_signed check (status <> 'live' or signed_by is not null)
);
create unique index if not exists item_objective_tag_one_idx on item_objective_tag (item_id) where status <> 'retired';
create index if not exists item_objective_tag_run_idx on item_objective_tag (run_id);
comment on table item_objective_tag is 'One question to one objective by its own numbers and words (ADR 0224); beats its kind''s link when live.';

create or replace view item_objective with (security_invoker = true) as
  select i.tenant_id, i.id as item_id, i.skill_set_code, i.template, i.difficulty, coalesce(t.lo_code, q.lo_code) as lo_code
  from item i
  left join skill s on s.tenant_id = i.tenant_id and s.rung_code = i.rung_code
    and i.skill_set_code is null and i.template = 'legacy'
  left join question_objective q
    on q.tenant_id = i.tenant_id and q.skill_set_code = coalesce(i.skill_set_code, s.code) and q.template = i.template
   and q.status = 'live'
  left join item_objective_tag t on t.item_id = i.id and t.status = 'live'
  where i.status = 'active' and coalesce(t.lo_code, q.lo_code) is not null;
comment on view item_objective is 'Each question with its objective: its own live tag (ADR 0224), else its kind''s live link (ADR 0195 item 3).';

create or replace view evidence_objective with (security_invoker = true) as
select e.id as evidence_id, e.tenant_id, e.child_id, e.item_result_id, i.skill_set_code, i.template,
       coalesce(t.lo_code, q.lo_code) as lo_code, e.observed_at
from evidence_placed e
join item_result r on r.id = e.item_result_id
join item i on i.id = r.item_id
left join skill s on s.tenant_id = i.tenant_id and s.rung_code = i.rung_code
  and i.skill_set_code is null and i.template = 'legacy'
left join question_objective q
  on q.tenant_id = i.tenant_id and q.skill_set_code = coalesce(i.skill_set_code, s.code) and q.template = i.template
 and q.status = 'live'
left join item_objective_tag t on t.item_id = i.id and t.status = 'live'
where e.confirmed_by is not null;
comment on view evidence_objective is
  'Each confirmed answer with its question''s objective: the question''s own live tag (ADR 0224), else its kind''s live link (ADR 0197 item 3). lo_code null: not yet linked.';

-- The child's objective states read the same key: the objective arm of graph_level_window, rewritten in place.
do $$
declare
  src text;
  was_join text := 'join question_objective q on q.tenant_id = i.tenant_id and q.skill_set_code = coalesce(i.skill_set_code, s.code)
                                and q.template = i.template and q.status = ''live''
      where p_objectives';
  now_join text := 'left join question_objective q on q.tenant_id = i.tenant_id and q.skill_set_code = coalesce(i.skill_set_code, s.code)
                                and q.template = i.template and q.status = ''live''
      left join item_objective_tag t on t.item_id = i.id and t.status = ''live''  -- the question''s own tag (ADR 0224)
      where p_objectives and coalesce(t.lo_code, q.lo_code) is not null';
  was_sel text := 'select distinct on (g.answer) ''objective''::text, g.tenant_id, g.child_id, q.lo_code,';
  now_sel text := 'select distinct on (g.answer) ''objective''::text, g.tenant_id, g.child_id, coalesce(t.lo_code, q.lo_code),';
begin
  src := pg_get_functiondef('public.graph_level_window(uuid,boolean)'::regprocedure);
  if position('item_objective_tag' in src) > 0 then
    return;  -- already rewritten
  end if;
  if position(was_join in src) = 0 or position(was_sel in src) = 0 then
    raise exception 'ADR 0224: graph_level_window no longer reads the kind link as 20270322090000 wrote it';
  end if;
  execute replace(replace(src, was_join, now_join), was_sel, now_sel);
end $$;

insert into access_table (schema_name, table_name, kind_code, key_column, key_type, data_class, reason) values
  ('public', 'item_objective_tag', null, null, null, 'school_wide', 'which objective one question leads to, by its own numbers and words')
on conflict (schema_name, table_name) do update set kind_code = excluded.kind_code, key_column = excluded.key_column,
  key_type = excluded.key_type, data_class = excluded.data_class, reason = excluded.reason;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select, insert, update on item_objective_tag to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on item_objective_tag to app_web;
    revoke insert, update, delete, truncate on item_objective_tag from app_web;
  end if;
end $$;

select internal.apply_conventions();
