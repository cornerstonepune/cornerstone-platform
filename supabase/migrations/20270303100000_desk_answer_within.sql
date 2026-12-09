-- School-OS slice F3, the parent desk: the yardstick a parent's wait is measured against on the educators' tickets page
-- (SO-class-desk, ADR 0150 item 6 / drawing E4, approved by Nimish 7 Dec 2026: "within one school day"). A row, not code:
-- the school changes it here. Hours from the parent's last message; a wait longer than this is shown as over the aim.
--
-- ADDITIVE ONLY: one config row per school. Written to run twice.

insert into config (tenant_id, key, value, description)
select id, 'desk.answer_within_hours', '24'::jsonb,
       'SO-class-desk (ADR 0150 E4): a parent waiting longer than this many hours since their last message is over the school''s aim (one school day, proposed and approved 7 Dec 2026).'
from tenant
on conflict (tenant_id, key) do nothing;
