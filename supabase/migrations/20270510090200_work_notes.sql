-- Work nudges (ADR 0260 item 8): the engine's ticker pushes an urgent task at once and falls back to WhatsApp or email
-- after 30 minutes unseen, pushes a late task the morning after, sends the 07:30 note on school days and pushes a new chat
-- message. Everything outward is behind `work.notes`, and WhatsApp and email start OFF.
--
-- * `work.notes`: which ways may be used: {"push": true, "email": false, "whatsapp": false}.
-- * `work.notes.words`: the words of every nudge (push, email, and the names of the approved WhatsApp templates); the
--   engine holds none. `{late}`, `{today}`, `{urgent}`, `{titles}`, `{title}`, `{n}` and `{link}` are filled in at send time.
-- * `pii.work_note_contacts`: the engine's one door to a member of staff's email and confirmed WhatsApp number (it has no
--   grant on pii.staff). A phone is given only once its owner answered "yes" to the first WhatsApp (`phone_ok_at`).
--
-- No table: what was sent is `task.alerted` (the engine may update only that column), a `change_log` row per person per day
-- for the morning note and one `change_log` row as the chat watermark.
--
-- ADDITIVE ONLY. Written to run twice.

insert into config (tenant_id, key, value, description)
select t.id, 'work.notes', '{"push": true, "email": false, "whatsapp": false}'::jsonb,
       'Which ways Work may nudge staff (ADR 0260): push to their phones; email; WhatsApp (only to a number its owner confirmed). Email and WhatsApp start off: the school switches them on.'
from tenant t
on conflict (tenant_id, key) do nothing;

insert into config (tenant_id, key, value, description)
select t.id, 'work.notes.words', $words${
  "urgent": {
    "push_title": "Urgent task",
    "push_body": "{title}",
    "email_subject": "Urgent task: {title}",
    "email_body": "An urgent task was given to you and has not been opened yet:\n\n{title}\n\nOpen it: {link}",
    "whatsapp_template": "cs_work_urgent",
    "whatsapp_params": ["{title}", "{link}"],
    "language": "en"
  },
  "late": {
    "push_title_one": "A task is late",
    "push_title_many": "{n} tasks are late",
    "push_body": "{titles}"
  },
  "morning": {
    "push_title": "Your day: {late} late, {today} due today, {urgent} urgent",
    "push_body": "{titles}",
    "email_subject": "Your day at school: {late} late, {today} due today, {urgent} urgent",
    "email_body": "Good morning.\n\nLate: {late}\nDue today: {today}\nUrgent: {urgent}\n\nFirst up:\n{titles}\n\nOpen your day: {link}",
    "whatsapp_template": "cs_work_morning",
    "whatsapp_params": ["{late}", "{today}", "{urgent}", "{titles}", "{link}"],
    "language": "en"
  },
  "chat": {
    "push_title": "New message",
    "push_title_room": "New message in {room}",
    "push_title_mention": "You were mentioned",
    "push_body": "Open Work chat"
  }
}$words$::jsonb,
       'The words of Work nudges (ADR 0260): push, email and the approved WhatsApp templates (UTILITY) by name with the order of their {{1}}, {{2}}… values. Fields in braces are filled in when sent.'
from tenant t
on conflict (tenant_id, key) do nothing;

-- The email and confirmed WhatsApp number of every active member of staff, for the engine's nudges. Each read is logged,
-- as `pii.ticket_alert_emails` does. `phone` is null until `phone_ok_at` is set; `phone_ok` says it is.
create or replace function pii.work_note_contacts(p_tenant uuid) returns table (staff_id uuid, email text, phone text, phone_ok boolean)
language plpgsql security definer set search_path = pii, public, pg_temp as $$
begin
  insert into public.access_log (tenant_id, actor, action) values (p_tenant, 'work nudges', 'read_pii_staff');
  return query
  select ps.staff_id, ps.email, case when ps.phone_ok_at is not null then ps.phone end, ps.phone_ok_at is not null
  from pii.staff ps join public.staff s on s.id = ps.staff_id and s.tenant_id = p_tenant and s.active
  where ps.tenant_id = p_tenant;
end $$;

revoke all on function pii.work_note_contacts(uuid) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function pii.work_note_contacts(uuid) to app_engine;
    grant select on change_log, staff_role_grant, staff_push, school_day, campus to app_engine;
    grant insert on change_log to app_engine;
  end if;
end $$;
