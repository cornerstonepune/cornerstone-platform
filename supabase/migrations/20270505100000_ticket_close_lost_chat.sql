-- A WhatsApp ticket whose chat is no longer on the school's desk can be closed, with a reason (live review 17-18 Dec 2026).
--
-- On live, three open tickets (Admissions and a G1 A chat, opened 12-15 Dec) counted on every founder's Parents badge, but
-- their chats were not on the desk the engine reads (closed or moved in Chatwoot, which the engine never records; ADR
-- 0233 lets only the desk's Answer and Close change a WhatsApp ticket). The page could not open them, so nobody could
-- answer or close them and the badge stayed at 4 for ever.
--
-- One door, `public.ticket_close(ticket, actor, note)`: a person who may see the ticket (`internal.ticket_seen`, the same
-- rule as `ticket_set_level`) closes an open ticket, saying why. The ticket is resolved, as the desk's Close does, and the
-- reason sits on its 'resolved' event. The page offers it only for a ticket whose chat the desk does not list; a chat the
-- desk lists is closed through the desk (it also closes the chat for the parent). Nothing else changes.
create or replace function public.ticket_close(p_ticket uuid, p_actor text, p_note text)
returns void
language plpgsql security definer set search_path = public, pii, pg_temp as $$
declare
  t ticket;
begin
  if btrim(coalesce(p_actor, '')) = '' then
    raise exception 'say who is closing this ticket';
  end if;
  if btrim(coalesce(p_note, '')) = '' then
    raise exception 'say why the ticket closes';
  end if;
  if not internal.ticket_seen(p_ticket) then
    raise exception 'this ticket is not one you may change' using errcode = '42501';
  end if;
  select * into t from ticket x where x.id = p_ticket for update;
  if t.state <> 'open' then
    raise exception 'this ticket is closed';
  end if;
  update ticket set state = 'resolved', resolved_at = now(), updated_at = now() where id = t.id;
  insert into ticket_event (tenant_id, ticket_id, kind, actor, note)
  values (t.tenant_id, t.id, 'resolved', btrim(p_actor), btrim(p_note));
end $$;

revoke all on function public.ticket_close(uuid, text, text) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function public.ticket_close(uuid, text, text) to app_web;
  end if;
end $$;
