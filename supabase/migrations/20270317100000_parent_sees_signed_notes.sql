-- A parent sees their child's signed assessment notes on the Progress tab (ADR 0196 item 7, Nimish 9 Dec 2026: "Yes, once
-- signed"). One door, `pii.parent_assessment_notes(parent, child)`, the parent's only read of them:
--   * the child is the parent's (`internal.parent_has_child`), in the parent's school;
--   * the child's consent is on record and the data register has not changed since (`consent_now`), as a sent report needs;
--   * per assessment, the newest SIGNED note only: a newer draft never shows, and an unsigned note never reaches a parent;
--   * the words with [child] left in (the page puts the first name in), never the facts behind them.
-- Nothing is sent: no WhatsApp, no email. ADDITIVE ONLY. Written to run twice.

create or replace function pii.parent_assessment_notes(p_parent uuid, p_child uuid)
returns table (assessment_key text, week date, signed_at timestamptz, words jsonb)
language sql stable security definer set search_path = pii, public, pg_temp as $$
  -- the three parts only, by name: whatever else a draft might ever hold stays in the school
  select n.assessment_key, n.week, n.approved_at,
         jsonb_build_object('where_now', d -> 'where_now', 'effort_next', d -> 'effort_next', 'at_home', d -> 'at_home')
  from (
    select distinct on (x.assessment_key) x.*
    from public.parent_note x
    join public.parent p on p.id = p_parent and p.tenant_id = x.tenant_id
    where x.child_id = p_child and x.assessment_key is not null and x.approved_by is not null
      and x.approved_at is not null
    order by x.assessment_key, x.created_at desc, x.id desc
  ) n
  cross join lateral (select (n.body::jsonb) -> 'draft' as d) b
  where internal.parent_has_child(p_parent, p_child)
    and exists (select 1 from public.consent_now c where c.tenant_id = n.tenant_id and c.child_id = p_child
                and c.decision = 'given' and c.register_unchanged)
  order by n.approved_at desc
$$;
comment on function pii.parent_assessment_notes(uuid, uuid) is
  'A parent''s own child''s signed assessment notes, newest signed per assessment, only with consent on record (ADR 0196).';
revoke all on function pii.parent_assessment_notes(uuid, uuid) from public;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_web') then
    grant execute on function pii.parent_assessment_notes(uuid, uuid) to app_web;
  end if;
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant execute on function pii.parent_assessment_notes(uuid, uuid) to app_engine;
  end if;
end $$;
