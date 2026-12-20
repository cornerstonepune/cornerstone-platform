-- A new school's roles start with the right `child_health` too (ADR 0234). 20270421090000 gave it to the roles that
-- look after a child's development on the schools that existed then, but internal.role_rights, which writes a new
-- school's roles, never learnt it: a new school (and every test database) had no one who could read a joining form's
-- "Growing up" part (nightly test_joining_form, 19 Dec). Live's roles already hold it; no row changes here.
create or replace function internal.role_rights(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  teaching constant text[] := array['assessments', 'children', 'curriculum', 'leave', 'money', 'register', 'stock',
                                    'tickets', 'timetable', 'today', 'work'];
begin
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group, reach)
  values (p_tenant, 'office', 'Office', 'campus', array['head', 'coordinator'], false, 14, null,
          '{"children": "all", "enrolment": "all", "consent": "all", "staff": "all"}')
  on conflict (tenant_id, code) do nothing;
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'owner', 'Owner', 'campus', array['owner'], false, -1, 'everything')
  on conflict (tenant_id, code) do nothing;
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'curriculum_lead', 'Curriculum lead', 'campus', array['head', 'coordinator'], false, 15, 'everything')
  on conflict (tenant_id, code) do nothing;
  update role r set rights = case
      when r.code = 'owner' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fee_terms', 'fees',
        'leave', 'money', 'notices', 'receipts', 'register', 'roles', 'setup', 'stock', 'tickets', 'timetable', 'today', 'documents',
        'work', 'events', 'playbooks']
      when r.code = 'office' then array['care', 'children', 'families', 'fees', 'leave', 'money', 'notices', 'receipts', 'register',
        'documents', 'work']
      when r.code = 'curriculum_lead' then array['assessments', 'children', 'curriculum', 'leave', 'money', 'stock', 'timetable', 'today', 'work']
      when r.code in ('mentor', 'special_educator', 'curriculum_team') then teaching
      when r.access_group = 'everything' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fees',
        'leave', 'money', 'receipts', 'register', 'stock', 'tickets', 'timetable', 'today', 'work']
      when r.access_group = 'own_classes' then teaching
      else array['leave', 'money', 'work'] end
    || case when r.code in ('coordinator', 'founder') then array['roles', 'setup', 'documents', 'events', 'playbooks'] else '{}'::text[] end
    || case when r.code in ('head', 'coordinator') then array['notices'] else '{}'::text[] end
    || case when r.code = 'head' then array['documents', 'events', 'playbooks'] else '{}'::text[] end
    || case when r.code in ('owner', 'founder', 'head', 'coordinator', 'deputy_coordinator', 'special_educator', 'class_teacher')
         then array['child_health'] else '{}'::text[] end
  where r.tenant_id = p_tenant and r.rights = '{}'
    and not exists (select from change_log c where c.tenant_id = p_tenant and c.table_name = 'role' and c.row_id = r.code);
end $$;
