-- "Got it, confirm next paper" (ADR 0212; Nimish's card 10 Dec 2026 02:08 UTC). A skill or objective at or above
-- next_sheet.promote_at on enough answers (state.min_events) but on too few answers or days for secure
-- (state.secure_min_answers, state.min_days) was "practising" (amber): one paper, however well done, could never be
-- anything else, so 149 of 205 written states said "practising" at 88% right on average. It is now its own state,
-- green, still worked on by the next paper (needs_work), which is what confirms it. The 2-day secure rule is unchanged.

-- every school's states, a new one's too: the one list (internal.school_states) gains the state after practising
create or replace function internal.school_states(p_tenant uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  insert into config (tenant_id, key, value, description)
  values (p_tenant, 'state.colours',
          '[{"code": "red", "words": "needs help", "count_words": "needs help"},
            {"code": "amber", "words": "practising", "count_words": "practising"},
            {"code": "green", "words": "got it", "count_words": "secure"},
            {"code": "grey", "words": "not enough yet", "count_words": "too few answers"}]'::jsonb,
          'The words each colour of a child''s map is said in, weakest first: `words` in a key or a legend, `count_words` in a count ("3 secure"). The four colours are fixed (a check on child_state.colour); their words are the school''s (CP-27: they were the table state_colour).')
  on conflict (tenant_id, key) do nothing;

  insert into child_state (tenant_id, code, ord, words, colour, needs_work, enough, severity, move_up, nearly,
                           card_group, why)
  select p_tenant, v.code, v.ord, v.words, v.colour, v.needs_work, v.enough, v.severity, v.move_up, v.nearly,
         v.card_group, v.why
  from (values
    ('patterned_error', 0, 'repeating mistake', 'red', true, true, 1, false, false, 'reteach',
     'the same mistake more than once'),
    ('emerging', 1, 'under half right', 'red', true, true, 2, false, false, 'emerging',
     'fewer than {next_sheet.demote_below} right'),
    ('practising', 2, 'practising', 'amber', true, true, 3, false, true, 'practising',
     'not yet {next_sheet.promote_at} right on enough answers and days'),
    ('got_it_confirm', 3, 'got it, confirm next paper', 'green', true, true, 4, false, true, 'practising',
     '{next_sheet.promote_at} right on one paper — the next paper confirms it'),
    ('secure_to_recheck', 4, 'secure, to re-check', 'amber', true, true, 4, false, true, 'practising',
     '{next_sheet.promote_at} right — to check again on a later paper'),
    ('secure', 5, 'secure', 'green', false, true, 5, false, false, 'secure',
     '{next_sheet.promote_at} right — a step up'),
    ('stretch_ready', 6, 'ready to move up', 'green', false, true, 5, true, false, 'move_up', 'ready to move up'),
    ('not_enough_yet', 7, 'not enough yet', 'grey', false, false, 4, false, false, 'not_enough_yet', null)
  ) v (code, ord, words, colour, needs_work, enough, severity, move_up, nearly, card_group, why)
  on conflict (tenant_id, code) do update set
    ord = excluded.ord, enough = excluded.enough, severity = excluded.severity, move_up = excluded.move_up,
    nearly = excluded.nearly, card_group = excluded.card_group, why = excluded.why;
end $function$;

select internal.school_states(t.id) from tenant t;

create or replace function public.graph_state_of(
  p_tenant uuid, p_n_events numeric, p_share numeric, p_days numeric, p_adults numeric, p_min_adults numeric,
  p_repeating text,
  p_latest_share numeric, p_rechecked boolean, p_harder boolean
) returns text
language sql stable set search_path = public as $$
  select case when p_n_events < t.min_events                                      then 'not_enough_yet'
              when p_repeating is not null                                        then 'patterned_error'
              when p_share < t.demote                                             then 'emerging'
              when p_share < t.promote or p_latest_share < t.promote
                   or (p_adults > 0 and p_adults < p_min_adults)                  then 'practising'
              when p_n_events < t.secure_min or p_days < t.min_days               then 'got_it_confirm'
              when not p_rechecked                                                then 'secure_to_recheck'
              when p_harder                                                       then 'stretch_ready'
              else 'secure' end
  from (select
          coalesce((select value::numeric from config where tenant_id = p_tenant and key = 'state.min_events'), 3)          as min_events,
          coalesce((select value::numeric from config where tenant_id = p_tenant and key = 'state.secure_min_answers'), 6)  as secure_min,
          coalesce((select value::numeric from config where tenant_id = p_tenant and key = 'state.min_days'), 2)            as min_days,
          coalesce((select value::numeric from config where tenant_id = p_tenant and key = 'next_sheet.promote_at'), 0.8)   as promote,
          coalesce((select value::numeric from config where tenant_id = p_tenant and key = 'next_sheet.demote_below'), 0.5) as demote
       ) t
$$;

-- every child's written states again by the rule above (derived rows; a confirm rebuilds a child the same way)
select public.rebuild_child_skill_state(x.child_id)
from (select distinct child_id from evidence_placed where confirmed_by is not null) x;
