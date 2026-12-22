-- Who is asked "How did it go?" on a lesson (ADR 0274, follow-up 21 Dec): the same rule lesson_feedback_save holds, as one
-- yes/no the website reads. The website could not ask it itself: under the staff tables' row rules a coordinator whose reach
-- is not 'all' cannot read their own staff row or role grants, so the card stayed hidden from them on staging.
create or replace function public.lesson_feedback_may(p_session uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select 'today' = any (public.my_rights())
       and d.on_date <= internal.school_day(me.tenant_id, now())
       and (x.led_by_staff_id = me.staff_id
            or exists (select from staff_role_grant g where g.staff_id = me.staff_id and g.school_class_id = x.school_class_id
                       and g.valid_from <= d.on_date and (g.valid_to is null or g.valid_to > d.on_date))
            or internal.my_roles() && array['coordinator', 'head', 'founder', 'owner'])
    from internal.resolve_staff() me
    join session x on x.id = p_session and x.tenant_id = me.tenant_id
    join school_day d on d.id = x.school_day_id), false)
$$;

revoke all on function public.lesson_feedback_may(uuid) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.lesson_feedback_may(uuid) to app_web;
  end if;
end $$;

select internal.apply_conventions();
