-- The engine sends parent messages as its own role (ADR 0332). Two rights it needs were missing, so as `app_engine` no message could go (page
-- check, point 213, 30 Dec 2026). Live sends today only because the engine still connects as the owner there.
--
-- 1. Before each batch it asks how many WhatsApp chats the school may still start today (`internal.whatsapp_left`, 20270428090000). That
--    migration took the function from everyone and gave it to no one, and `app_engine` never had the way into the schema `internal`.
-- 2. The same migration gave it `update` on the two message tables, and `internal.apply_conventions()`, at its end, took it back: a table
--    with a statement trigger on `internal.forbid_change` is taken for a ledger, which is only ever added to. These two carry that trigger
--    against TRUNCATE alone: their rows do move (queued, sent, failed). So they are guarded by a function of their own, and stay guarded.
--
-- The engine gets the columns its send writes, never the words, the audience or who approved.
create or replace function internal.forbid_truncate() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception '% is never emptied: a message sent to parents is kept', tg_table_name;
end $$;
revoke all on function internal.forbid_truncate() from public;

drop trigger if exists parent_message_no_truncate on parent_message;
create trigger parent_message_no_truncate before truncate on parent_message
  for each statement execute function internal.forbid_truncate();
drop trigger if exists parent_message_send_no_truncate on parent_message_send;
create trigger parent_message_send_no_truncate before truncate on parent_message_send
  for each statement execute function internal.forbid_truncate();

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant usage on schema internal to app_engine;
    grant execute on function internal.whatsapp_left(uuid) to app_engine;
    grant update (state, template_name, template_id, template_state, template_reason, tested_at, tested_by) on parent_message to app_engine;
    grant update (state, error, sent_at, updated_at) on parent_message_send to app_engine;
  end if;
end $$;

select internal.apply_conventions();
