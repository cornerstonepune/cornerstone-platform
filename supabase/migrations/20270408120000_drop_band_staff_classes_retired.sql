-- ADR 0217 step 2: the second homes go. Nothing reads them since 20270408090000 and 20270408100000 (live, checked
-- 11 Dec 2026); the 48 `retired` tables were exported first (engine server ~/backups/retired-2026-12-11.dump, row counts
-- equal live). Each drop is a catalogue change only (no table rewrite); a short lock wait so a busy table makes this
-- fail and be retried rather than queue every page behind it.
set lock_timeout = '5s';

-- a view that still read one of them would break: refuse first (functions reading child.band were rewritten and
-- checked by 20270408100000; a function body is not tracked as a dependency, so the retired schema is searched by name)
do $$
declare n int;
begin
  select count(*) into n from pg_depend d
  join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
  where d.classid in ('pg_rewrite'::regclass, 'pg_proc'::regclass)
    and ((d.refobjid = 'public.child'::regclass and a.attname = 'band')
      or (d.refobjid = 'public.staff'::regclass and a.attname in ('classes', 'subjects')));
  if n > 0 then raise exception 'a view still reads child.band or staff.classes/subjects (% dependencies)', n; end if;
  if exists (select from pg_proc p join pg_namespace s on s.oid = p.pronamespace
             where s.nspname in ('public', 'pii', 'internal')
               and p.prosrc ~* '\mretired\.') then
    raise exception 'a function still names the retired schema';
  end if;
end $$;

-- 1. A child's grade lives in this school year's `year_programme` (child_grade, child_now.band).
alter table child drop constraint if exists child_tenant_id_band_fkey;
alter table child drop column band;

-- 2. A person's classes and subjects are their grants (`staff_list`, `staff.teach`).
alter table staff drop column classes, drop column subjects;

-- 3. The retired schema (CP-27 groups 1-3), exported above.
drop schema if exists retired cascade;
