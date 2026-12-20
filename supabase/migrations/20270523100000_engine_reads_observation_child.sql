-- The records tidy (engine family tidy, ADR 0194) runs as the engine's own role and deletes an inactive child only when
-- no table refers to it: it reads every foreign key to `child`, pii.observation's among them (ADR 0247). That table
-- was made after the engine's grants, so the tidy stopped on "permission denied for table observation" (nightly
-- test_family_tidy, audit 20 Dec P2). The engine may read which child a note is about, and nothing else of the note.
do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant usage on schema pii to app_engine;
    grant select (child_id, tenant_id) on pii.observation to app_engine;
  end if;
end $$;
