-- Parents get fees and daycare only, for now (Nimish, 28 Dec 2026: "we need to switch off the parent ticketing part because the teachers are
-- not onboarded ... only have the fee part and the daycare part activated. The ticketing part, the report cards part, and all, we'll keep it
-- switched off for now").
--
-- One row, config `parent.pages_off`: the parts of the parents' pages switched off, of `messages`, `progress` and `timetable`
-- (apps/web/lib/parent-pages.ts). An empty list, or no row, shows them all. Switched off in the school that runs daycare at one campus
-- (config `care.campus`: the live one); any other school starts with everything on. To bring a part back, take its word off the list: no deploy.
-- Nothing is deleted: messages already sent stay with the staff, notes stay signed. Written to run twice; a list the school has set is left alone.
insert into config (tenant_id, key, value, description)
select t.id, 'parent.pages_off',
       case when exists (select 1 from config g where g.tenant_id = t.id and g.key = 'care.campus') then '["messages", "progress", "timetable"]'::jsonb else '[]'::jsonb end,
       'The parts of the parents'' pages switched off: any of messages (Messages, Tell the school, Report a problem), progress (attendance and assessment notes) and timetable. Empty: all show.'
from tenant t
on conflict (tenant_id, key) do nothing;
