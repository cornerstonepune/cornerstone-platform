-- The records tidy (engine family tidy, ADR 0194) runs as the engine's own role and deletes an inactive child only when no table
-- refers to it: it reads every foreign key to `child`. pii.finance_invoice (ADR 0282, 20270609090000_finance_gst.sql) refers to a
-- child and the engine had no read on it, so the tidy stopped on "permission denied for table finance_invoice" (test_family_tidy,
-- 22 Dec 2026). As for pii.observation (20270523100000): the engine may read which child an invoice is for, and nothing else of it.
do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant usage on schema pii to app_engine;
    grant select (child_id) on pii.finance_invoice to app_engine;
  end if;
end $$;
