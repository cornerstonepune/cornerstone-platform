-- ADR 0246: a late ticket reminds a set number of times, then stops.
--
-- `ticket_level.max_reminders`: the most alerts one deadline sends (step 1 at the deadline, then one each
-- `repeat_minutes`), a row the school edits in Setup > Tickets, never code. Before this a level with a repeat reminded
-- for ever: four forgotten test chats emailed the coordinators every 4 hours, all night, for days (16 Dec 2026).
-- Seeded: Urgent 4 (deadline + 1 h 30 min), High 3, Normal 2, Low 1 (it has no repeat). The engine also counts a
-- 'school' level's lateness in school minutes only, so no reminder goes at night or on a holiday (engine code).
--
-- ADDITIVE ONLY: one column with a default, four seeded values, the seed function for a new school. Written to run twice.

alter table ticket_level add column if not exists max_reminders integer not null default 3
  check (max_reminders between 1 and 20);

update ticket_level set max_reminders = case level when 4 then 4 when 3 then 3 when 2 then 2 else 1 end, updated_at = now()
where max_reminders = 3 and level <> 3;

-- a new school's seeded levels get the same four values as they are made (the seed itself, ADR 0238's version, is left
-- as it is; a level is only ever inserted by the seed)
create or replace function internal.ticket_level_reminders() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.max_reminders := case new.level when 4 then 4 when 3 then 3 when 2 then 2 else 1 end;
  return new;
end $$;

drop trigger if exists ticket_level_reminders on ticket_level;
create trigger ticket_level_reminders before insert on ticket_level
  for each row execute function internal.ticket_level_reminders();
