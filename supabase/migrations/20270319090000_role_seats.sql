-- Each stakeholder's seat (ADR 0199, Nimish 9 Dec 2026 priority b; matrix https://claude.ai/artifact/TB842BHmHxvGpmfJxZePVk).
--
--   * Mentor, Special educator or counsellor, and Curriculum team sit in the 'everything' access group, so ADR 0174's
--     starting rows gave them Fees, Daycare and clubs, Receipts and Families. They are teaching roles: they get the
--     teaching screens (the class roles' rights) and no money or family screens. Nobody holds any of the three on 9 Dec.
--   * A new role, Curriculum lead (asked by the curriculum engine thread, ADR 0195): the teaching screens and
--     Curriculum, whole school, no money, families or tickets. Holding it does not make anyone a signer: who signs is
--     config `curriculum.signer.*`, unchanged.
--   * A role whose rights were ever saved on Roles and access (a change_log row 'role') is left as the school set it.
--   * internal.role_rights (a new school's starting rows) says the same. Same signature; no new table or function.
-- ADDITIVE ONLY. Written to run twice.

-- as 20270312090000, with the three teaching roles narrowed and Curriculum lead added
create or replace function internal.role_rights(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  teaching constant text[] := array['assessments', 'children', 'curriculum', 'leave', 'money', 'register', 'stock',
                                    'tickets', 'timetable', 'today'];
begin
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group, reach)
  values (p_tenant, 'office', 'Office', 'campus', array['head', 'coordinator'], false, 14, null,
          '{"children": "all", "enrolment": "all", "consent": "all", "staff": "all"}')
  on conflict (tenant_id, code) do nothing;
  -- Owner (Nimish, 8 Dec 2026): held by the founders, manages every role including itself. Given by a grant, never by
  -- this file.
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'owner', 'Owner', 'campus', array['owner'], false, -1, 'everything')
  on conflict (tenant_id, code) do nothing;
  -- Curriculum lead (ADR 0199): reads the whole school's children's work to shape the curriculum
  insert into role (tenant_id, code, label, scope, may_grant, one_per_class, ord, access_group)
  values (p_tenant, 'curriculum_lead', 'Curriculum lead', 'campus', array['head', 'coordinator'], false, 15, 'everything')
  on conflict (tenant_id, code) do nothing;
  update role r set rights = case
      when r.code = 'owner' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fees', 'leave',
        'money', 'notices', 'receipts', 'register', 'roles', 'setup', 'stock', 'tickets', 'timetable', 'today']
      when r.code = 'office' then array['care', 'children', 'families', 'fees', 'leave', 'money', 'notices', 'receipts', 'register']
      when r.code = 'curriculum_lead' then array['assessments', 'children', 'curriculum', 'leave', 'money', 'stock', 'timetable', 'today']
      -- teaching roles in the 'everything' group: the teaching screens, no money or family screens (ADR 0199)
      when r.code in ('mentor', 'special_educator', 'curriculum_team') then teaching
      when r.access_group = 'everything' then array['assessments', 'care', 'children', 'curriculum', 'families', 'fees',
        'leave', 'money', 'receipts', 'register', 'stock', 'tickets', 'timetable', 'today']
      when r.access_group = 'own_classes' then teaching
      else array['leave', 'money'] end
    || case when r.code in ('coordinator', 'founder') then array['roles', 'setup'] else '{}'::text[] end
    || case when r.code in ('head', 'coordinator') then array['notices'] else '{}'::text[] end
  where r.tenant_id = p_tenant and r.rights = '{}'
    and not exists (select from change_log c where c.tenant_id = p_tenant and c.table_name = 'role' and c.row_id = r.code);
end $$;

-- Every school now: the new role, then the three narrowed where the school never saved them.
do $$
declare t uuid;
begin
  for t in select id from tenant loop
    perform internal.role_rights(t); -- adds curriculum_lead and gives it its rights (a role with no rights yet)
    update role r set rights = array['assessments', 'children', 'curriculum', 'leave', 'money', 'register', 'stock',
                                     'tickets', 'timetable', 'today']
    where r.tenant_id = t and r.code in ('mentor', 'special_educator', 'curriculum_team')
      and not exists (select from change_log c where c.tenant_id = t and c.table_name = 'role' and c.row_id = r.code);
  end loop;
end $$;
