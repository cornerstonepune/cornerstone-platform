-- Notices and messages are one page (ADR 0257, Nimish 18 Dec 2026). A message that goes on the Home page now carries the
-- event's day and the Home page's last day the writer picked (`audience.on`, `audience.until`, "YYYY-MM-DD"), as a notice
-- published straight to the Home page always did. Only `message_approve` changes: the same checks, the same rows, plus the two
-- days on the `school_notice` it makes. No table changes. Written to run twice.

create or replace function public.message_approve(p_message uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare me record; m parent_message%rowtype; queued integer; nid uuid; d_on date; d_until date;
begin
  me := internal.message_writer();
  if not ('owner' = any (internal.my_roles())) then
    raise exception 'only an Owner approves a message to parents';
  end if;
  select * into m from parent_message where id = p_message and tenant_id = (select s.tenant_id from internal.resolve_staff() s) for update;
  if m.id is null then
    raise exception 'no such message';
  end if;
  if m.state <> 'draft' then
    raise exception 'this message was already approved or stopped';
  end if;
  if m.tested_at is null then
    raise exception 'send a test first';
  end if;
  if 'whatsapp' = any (m.channels) and m.template_state is distinct from 'approved' then
    raise exception 'WhatsApp has not approved this message yet';
  end if;
  insert into parent_message_send (tenant_id, message_id, family_id, parent_id, channel)
  select m.tenant_id, m.id, a.family_id, a.parent_id, w.channel
  from internal.message_audience(m.tenant_id, m.audience) a
  cross join lateral (values ('email', a.has_email), ('whatsapp', a.has_phone)) as w (channel, has)
  where w.has and w.channel = any (m.channels)
  on conflict do nothing;
  get diagnostics queued = row_count;
  if (select count(*) from parent_message_send s where s.message_id = m.id and s.channel = 'whatsapp') > internal.whatsapp_left(m.tenant_id) then
    raise exception 'this would start more WhatsApp chats than are left today: send to fewer families, or wait';
  end if;
  -- the event's day and the Home page's last day, when the writer gave them (ADR 0257); a day already past is dropped
  d_on := case when m.audience ->> 'on' ~ '^\d{4}-\d{2}-\d{2}$' then (m.audience ->> 'on')::date end;
  d_until := case when m.audience ->> 'until' ~ '^\d{4}-\d{2}-\d{2}$' then (m.audience ->> 'until')::date end;
  if d_on < internal.school_day(m.tenant_id, now()) then d_on := null; end if;
  if d_until < internal.school_day(m.tenant_id, now()) then d_until := null; end if;
  if 'home' = any (m.channels) then
    insert into school_notice (tenant_id, title, body, on_date, until_date, grades, published_by)
    values (m.tenant_id, left(m.title, 80), left(m.body || coalesce(E'\n' || m.link, ''), 600), d_on,
            greatest(d_until, d_on),
            nullif(array(select jsonb_array_elements_text(m.audience -> 'grades')), '{}'), me.staff_id)
    returning id into nid;
  end if;
  update parent_message set approved_at = now(), approved_by = me.staff_id, notice_id = nid,
         state = case when queued > 0 then 'sending' else 'sent' end
   where id = m.id;
  return queued;
end $$;


revoke all on function public.message_approve(uuid) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.message_approve(uuid) to app_web;
  end if;
end $$;
