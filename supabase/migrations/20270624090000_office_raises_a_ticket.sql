-- The office raises a ticket for a parent (ADR 0308; Nimish, 29 Dec 2026: "there needs to be like some way to raise a ticket"): what a parent
-- said on the phone or at the gate, written down on the family's page, becomes the same typed ticket the parent's own form makes (ADR 0273),
-- with the same level, owner, clock and readers.
--
--   * `pii.raise_request`: the office's one door. It files through the parent's door (`pii.file_parent_request_typed`), so every check of the
--     type, the child and an absence's days is that one's, then marks the request as not from the page (`channel` 'outside': it is never relayed
--     to a chat, and the family's page says the office wrote it), and logs who raised it.
--
-- ADDITIVE: one function. Nothing is sent to a parent. Written to run twice.

-- Refusals: 42501 the signed-in person is not the office (the 'everything' reach of staff) or the parent is not of their school; the parent's
-- door's own for the rest (42501 a child of another family; 23514 an unknown type, no words, an absence without its child and days).
create or replace function pii.raise_request(p_parent uuid, p_child uuid, p_type text, p_body text,
                                             p_from date, p_to date, p_actor text) returns uuid
language plpgsql security definer set search_path = pii, public, pg_temp as $$
declare
  made uuid;
begin
  if coalesce(public.my_reach('staff'), '') <> 'all' or btrim(coalesce(p_actor, '')) = '' or not exists (
    select 1 from public.parent p where p.id = p_parent and p.tenant_id = public.my_tenant()
  ) then
    raise exception 'not the office, or not a parent of this school' using errcode = '42501';
  end if;
  made := pii.file_parent_request_typed(p_parent, p_child, p_type, p_body, p_from, p_to, '[]'::jsonb);
  update pii.parent_request set channel = 'outside' where id = made;
  insert into public.access_log (tenant_id, actor, child_id, action)
  values (public.my_tenant(), btrim(p_actor), p_child, 'raise_request');
  return made;
end $$;

revoke all on function pii.raise_request(uuid, uuid, text, text, date, date, text) from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.raise_request(uuid, uuid, text, text, date, date, text) to app_web;
  end if;
end $$;
