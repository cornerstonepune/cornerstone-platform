-- Every website row rule (`web_rule`, 38 tables) said the person's reach as a comparison outside its sub-select:
--   `(select my_reach('papers')) = 'all' or ((select my_reach('papers')) = 'own' and …)`
-- Postgres plans a sub-select as an InitPlan, one value it does not know yet, and guesses that a column compared to an
-- unknown value matches 1 row in 200. Two of them `and`-ed with the tenant gave every guarded table an estimate of one
-- row, whatever it holds, so every page's query was planned as nested loops over single rows. On My day and the paper
-- lists that meant the roll (`child_now`, a union of three enrolment branches) was re-read once per candidate row:
-- 44,469 enrolment index scans for 183 papers, 106,920 for 440 answers. Measured on a copy of CI's e2e database:
-- the paper list 2.4 s, My day's section counts 3.5 s, the check queue 1.1 s — and growing with every row a test adds,
-- which is why browser shard 3 slowed to a crawl near the end of a nightly run and u65/u66/u76 timed out (7 Dec 2026).
--
-- The fix is the same rule with the comparison inside the sub-select:
--   `(select my_reach('papers') = 'all') or ((select my_reach('papers') = 'own') and …)`
-- Now the InitPlan returns the boolean itself. Postgres estimates an unknown boolean at a half, not a two-hundredth,
-- the row estimates become the tables' own sizes, and it picks hash joins and a single pass over the roll.
-- Same rows for the same person: the three queries above become 0.07 s, 0.15 s and 0.03 s, and `pg_policies` reads back
-- identical bar the brackets. Triggers, grants and row security are untouched (all 336 policies compared, 7 Dec 2026).
--
-- Only the wording of the generated rule changes: `internal.apply_conventions()` is redefined as in
-- 20270125230000_cp27_one_proposal_list_and_eval_set.sql with that one change, and run again (ADR 0149).

create or replace function internal.apply_conventions() returns void
language plpgsql set search_path = public as $$
declare t record; a record; p record; cond text; rule text;
begin
  for t in
    select n.nspname as s, c.relname as r
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname in ('public', 'pii')
  loop
    select * into a from access_table x where x.schema_name = t.s and x.table_name = t.r;
    if not found then
      raise exception 'table %.% is in no access_table row: list it as child_data or school_wide in the migration that creates it (CP-4)',
        t.s, t.r;
    end if;
    execute format('alter table %I.%I enable row level security', t.s, t.r);
    execute format('alter table %I.%I force row level security', t.s, t.r);
    execute format('drop policy if exists service_role_all on %I.%I', t.s, t.r);
    execute format(
      'create policy service_role_all on %I.%I for all to service_role using (true) with check (true)',
      t.s, t.r);
    for p in select policyname from pg_policies
             where schemaname = t.s and tablename = t.r and policyname <> 'service_role_all' loop
      execute format('drop policy %I on %I.%I', p.policyname, t.s, t.r);
    end loop;
    if exists (select from pg_roles where rolname = 'app_engine') then
      execute format('create policy engine_all on %I.%I for all to app_engine using (true) with check (true)',
        t.s, t.r);
    end if;
    if exists (select from pg_roles where rolname = 'app_web') then
      if a.data_class = 'school_wide' then
        execute format('create policy web_all on %I.%I as permissive for all to app_web using (true) with check (true)',
          t.s, t.r);
      elsif a.key_type = 'approval_target' then
        -- a report's approval through the report's child, a paper's through the paper, a class card's through its
        -- class, each by the reach of its own kind of record; every other kind is the school's (CP-27)
        rule := format(
          'tenant_id = (select public.my_tenant()) and case kind '
          'when ''parent_note'' then (select public.my_reach(''reports'') = ''all'') or ((select public.my_reach(''reports'') = ''own'') '
          'and %1$I = any ((select public.my_ids(''reports'', ''parent_note''))::text[])) '
          'when ''sheet'' then (select public.my_reach(''papers'') = ''all'') or ((select public.my_reach(''papers'') = ''own'') '
          'and %1$I = any ((select public.my_ids(''papers'', ''sheet''))::text[])) '
          'when ''class_card'' then (select public.my_reach(''learning'') = ''all'') or ((select public.my_reach(''learning'') = ''own'') '
          'and detail ->> ''section'' = any ((select public.my_sections(''learning''))::text[])) '
          'else true end', a.key_column);
        execute format('create policy web_rule on %I.%I as permissive for all to app_web using (%s) with check (%s)',
          t.s, t.r, rule, rule);
      else
        cond := case a.key_type
          when 'staff' then format('%I = (select public.signed_in_staff())', a.key_column)
          -- a row with no child named is open to everyone who reaches the kind (a spare paper blueprint)
          when 'child_open' then format('(%1$I is null or %1$I = any ((select public.my_ids(%2$L, ''child''))::uuid[]))',
                                        a.key_column, a.kind_code)
          when 'section' then format('%I = any ((select public.my_sections(%L))::text[])', a.key_column, a.kind_code)
          else format('%I = any ((select public.my_ids(%L, %L))::uuid[])', a.key_column, a.kind_code, a.key_type)
        end;
        rule := format('tenant_id = (select public.my_tenant()) and ((select public.my_reach(%1$L) = ''all'') '
                       'or ((select public.my_reach(%1$L) = ''own'') and %2$s))', a.kind_code, cond);
        execute format('create policy web_rule on %I.%I as permissive for all to app_web using (%s) with check (%s)',
          t.s, t.r, rule, rule);
      end if;
    end if;
    execute format('drop trigger if exists touch_updated_at on %I.%I', t.s, t.r);
    execute format(
      'create trigger touch_updated_at before update on %I.%I '
      'for each row execute function internal.touch_updated_at()',
      t.s, t.r);
  end loop;
  if exists (select from pg_roles where rolname = 'app_engine') then
    for t in
      select distinct tgrelid::regclass as ledger from pg_trigger
      where tgfoid = 'internal.forbid_change'::regproc and tgtype & 1 = 0  -- a statement's guard: the whole table
    loop
      execute format('revoke update, delete, truncate on %s from app_web, app_engine', t.ledger);
    end loop;
  end if;
end $$;

select internal.apply_conventions();
