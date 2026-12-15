-- ADR 0238: a ticket type can name roles that see every ticket of that type (Nimish, 15 Dec 2026, asked whether the
-- office, Lakshmi, should see Admissions tickets: "yes she should"). Beside a class's educators (their classes' tickets)
-- and the desk readers (every ticket), a person holding a role in the type's `seen_by` today, by a grant, sees, answers
-- and is alerted for every ticket of that type, whatever its class. Seeded: Admissions → ops (Lakshmi's role today).
-- The school's rule, so a row, not code. ADDITIVE: one column with a default, three functions redefined.

alter table ticket_type add column if not exists seen_by text[] not null default '{}';

-- The seed, as before, with Admissions seen by the ops role (a role the school lacks is left out, never invented).
create or replace function internal.ticket_seed(p_tenant uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into ticket_level (tenant_id, level, label, reply_minutes, clock, owner_role, escalate_roles, repeat_minutes,
                            auto_close_days)
  select p_tenant, v.level, v.label, v.minutes, v.clock,
         (select r.code from role r where r.tenant_id = p_tenant and r.code = v.owner),
         array(select r.code from role r where r.tenant_id = p_tenant and r.code = any (v.escalate) order by r.code),
         v.repeat, v.close_days
  from (values
    (4, 'Urgent', 60,  'always', 'head',        array['founder'],     30,   null::int),
    (3, 'High',   120, 'school', 'coordinator', array['head'],        120,  null),
    (2, 'Normal', 600, 'school', null,          array['coordinator'], 240,  null),
    (1, 'Low',    600, 'school', null,          array[]::text[],      null, 3)
  ) v (level, label, minutes, clock, owner, escalate, repeat, close_days)
  on conflict (tenant_id, level) do nothing;

  insert into ticket_type (tenant_id, code, group_label, label, level, ord, seen_by)
  select p_tenant, v.code, v.grp, v.label, v.level, v.ord,
         array(select r.code from role r where r.tenant_id = p_tenant and r.code = any (v.seen) order by r.code)
  from (values
    ('absence',    'Attendance', 'Absence',    2, 1, array[]::text[]),
    ('concern',    'Child',      'Concern',    3, 2, array[]::text[]),
    ('grievance',  'Complaints', 'Grievance',  4, 3, array[]::text[]),
    ('admissions', 'Admissions', 'Admissions', 1, 4, array['ops']),
    ('transport',  'Transport',  'Transport',  2, 5, array[]::text[]),
    ('events',     'Events',     'Events',     1, 6, array[]::text[]),
    ('other',      'Other',      'Other',      2, 7, array[]::text[])
  ) v (code, grp, label, level, ord, seen)
  on conflict (tenant_id, code) do nothing;
end $$;

-- the schools there today: Admissions seen by ops, where the school has the role and the type
update ticket_type t set seen_by = array(select r.code from role r where r.tenant_id = t.tenant_id and r.code = 'ops')
where t.code = 'admissions' and t.seen_by = '{}';

-- The tickets the signed-in member of staff may see, with the `tickets` right: the class's educators their classes', the
-- desk readers every one, and a holder (by a grant today) of a role in a ticket type's `seen_by` every ticket of that type.
-- The one place this is decided: the queue, the story, the changes, the dashboard and the bell all read through it.
create or replace function internal.visible_tickets() returns setof ticket
language sql stable security definer set search_path = public, pii, pg_temp as $$
  select t.*
  from ticket t
  join pii.my_ticket_classes() m on true
  where t.tenant_id = public.my_tenant() and 'tickets' = any (public.my_rights())
    and (m.all_classes
      or t.class_label in (
        select internal.class_label(sc.grade_code, sc.section) from school_class sc where sc.id = any (m.class_ids))
      or t.type_code in (
        select ty.code from ticket_type ty
        join internal.resolve_staff() me on me.tenant_id = ty.tenant_id
        join staff_role_grant g on g.tenant_id = me.tenant_id and g.staff_id = me.staff_id
          and g.valid_from <= internal.school_day(me.tenant_id, now())
          and (g.valid_to is null or g.valid_to > internal.school_day(me.tenant_id, now()))
        where g.role_code = any (ty.seen_by)))
$$;

-- As ADR 0237's, and without roles also the holders of a role in the ticket type's `seen_by` (by a grant today).
create or replace function public.ticket_push_targets(p_tenant uuid, p_ticket uuid, p_roles text[] default null)
returns table (endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public, pg_temp as $$
  with today as (select internal.school_day(p_tenant, now()) as d),
  t as (select class_label, type_code from ticket where id = p_ticket and tenant_id = p_tenant),
  grants as (
    select g.staff_id, g.role_code, g.school_class_id
    from staff_role_grant g
    join staff s on s.id = g.staff_id and s.tenant_id = p_tenant and s.active
    cross join today
    where g.tenant_id = p_tenant and g.valid_from <= today.d and (g.valid_to is null or g.valid_to > today.d)
  ),
  ticket_people as (  -- the tickets right, by a grant or by the main role
    select g.staff_id from grants g join role r on r.tenant_id = p_tenant and r.code = g.role_code
    where 'tickets' = any (r.rights)
    union
    select s.id from staff s join role r on r.tenant_id = p_tenant and r.code = s.role_code
    where s.tenant_id = p_tenant and s.active and 'tickets' = any (r.rights)
  ),
  who as (
    select g.staff_id from grants g
    where p_roles is not null and g.role_code = any (p_roles)
    union
    select g.staff_id from grants g, t
    where p_roles is null and t.class_label is not null
      and g.school_class_id in (select sc.id from school_class sc where sc.tenant_id = p_tenant
                                  and internal.class_label(sc.grade_code, sc.section) = t.class_label)
    union
    select g.staff_id from grants g, t
    where p_roles is null and t.class_label is null
      and g.role_code in (select r.role_code from desk_reader r where r.tenant_id = p_tenant)
    union
    select g.staff_id from grants g, t
    join ticket_type ty on ty.tenant_id = p_tenant and ty.code = t.type_code
    where p_roles is null and g.role_code = any (ty.seen_by)
  )
  select p.endpoint, p.p256dh, p.auth from staff_push p
  where p.tenant_id = p_tenant and p.staff_id in (select staff_id from who intersect select staff_id from ticket_people)
$$;
