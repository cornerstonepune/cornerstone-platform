-- A child's state per objective, by the one state rule (ADR 0197 items 3-4; build step 1).
--
-- 1. `evidence_objective`: every confirmed answer the graph counts (`evidence_placed`: the latest correction, never a
--    question left out of the marks) with the objective its question's kind leads to through the LIVE
--    `question_objective` link (ADR 0195 item 3), whatever the question's own status is now, so a child's past answers
--    keep counting when a question is retired (the curriculum thread's goal A7). `lo_code` is null while the kind has no
--    live link: "not yet linked", counted, never guessed. Agreed with the curriculum thread 9 Dec 11:16 UTC: this view,
--    not `item_objective` (active items only).
-- 2. `graph_level_window(p_child, p_objectives)`: the window's one body, with a third scope, `objective`, read only when
--    asked. `graph_level_window(p_child)` stays what every caller reads (skills and sets), now a call of it, so the levels
--    page computes no objective. Columns, rule and thresholds unchanged.
-- 3. `graph_objective_states(p_child)`: per child, objective and level, the state from `graph_state_of` with the same
--    seeded numbers, the window's counts, every answer ever (`n_answers`), first and last seen, and the repeating
--    mistake. Derived (Ring B): read on demand, written by nobody. An objective with no answer has no row ("not seen").

create or replace view evidence_objective with (security_invoker = true) as
select e.id as evidence_id, e.tenant_id, e.child_id, e.item_result_id, i.skill_set_code, i.template, q.lo_code,
       e.observed_at
from evidence_placed e
join item_result r on r.id = e.item_result_id
join item i on i.id = r.item_id
left join question_objective q
  on q.tenant_id = i.tenant_id and q.skill_set_code = i.skill_set_code and q.template = i.template and q.status = 'live'
where e.confirmed_by is not null;
comment on view evidence_objective is
  'Each confirmed answer with the objective its question''s kind leads to through the live link, whatever the question''s status (ADR 0197 item 3). lo_code null: not yet linked.';

create or replace function public.graph_level_window(p_child uuid, p_objectives boolean)
returns table (scope text, tenant_id uuid, child_id uuid, unit text, rung_code text, difficulty text, level_ord int,
               n_events int, n_correct int, share numeric, days int, adults int, latest_share numeric,
               repeating text, rechecked boolean, harder boolean, latest_at timestamptz, min_adults int)
language sql stable set search_path = public as $$
  with th as (  -- every school's numbers; one with no row yet reads the seed's
    select t.id as tenant_id,
           coalesce((select value::numeric from config where tenant_id = t.id and key = 'state.window_answers'), 10)     as win,
           coalesce((select value::numeric from config where tenant_id = t.id and key = 'state.repeat_min'), 2)          as repeat_min,
           coalesce((select value::numeric from config where tenant_id = t.id and key = 'state.repeat_clears_after'), 3) as clears,
           coalesce((select value::numeric from config where tenant_id = t.id and key = 'state.recheck_days'), 14)       as recheck,
           coalesce((select value::numeric from config where tenant_id = t.id and key = 'next_sheet.promote_at'), 0.8)   as promote
    from tenant t
  ), ans as (  -- the answers, read once: one arm for a child, one for the school, each planned at its own size
    select g.* from graph_answer g where g.child_id = p_child
    union all
    select g.* from graph_answer g where p_child is null
  ), a as (  -- skills and sets, or objectives: p_objectives is one switch on each arm, so only one side is read
    select 'skill'::text as scope, g.tenant_id, g.child_id, g.skill_code as unit, g.rung_code, g.difficulty,
           g.level_ord, g.correct, g.misconception_codes, g.observed_at, g.seen_by, g.day, g.pos, g.id
    from ans g
    where not p_objectives
    union all
    select * from (
      select distinct on (g.answer) 'set'::text, g.tenant_id, g.child_id, g.skill_set_code, null::text, g.difficulty,
             g.level_ord, g.correct, g.misconception_codes, g.observed_at, g.seen_by, g.day, g.pos, g.id
      from ans g
      where g.skill_set_code is not null and not p_objectives
      order by g.answer, g.id
    ) s
    union all
    select * from (  -- each answer once under the objective its question's kind leads to (ADR 0197 item 3): the
      -- live link, whatever the item's status, as `evidence_objective` says it; joined here to the small tables only,
      -- inside the arm the switch turns off, so the levels page never reads them (a join in `ans` ran per answer)
      select distinct on (g.answer) 'objective'::text, g.tenant_id, g.child_id, q.lo_code, null::text, g.difficulty,
             g.level_ord, g.correct, g.misconception_codes, g.observed_at, g.seen_by, g.day, g.pos, g.id
      from ans g
      join item_result r on r.id = g.answer
      join item i on i.id = r.item_id
      join question_objective q on q.tenant_id = i.tenant_id and q.skill_set_code = i.skill_set_code
                                and q.template = i.template and q.status = 'live'
      where p_objectives
      order by g.answer, g.id
    ) o
  ), k as (  -- one key per unit and level that hashes: rung and difficulty may be null, so they are said as '' here
    select a.*, coalesce(a.rung_code, '') as rk, coalesce(a.difficulty, '') as dk from a
  ), r0 as (
    select k.*, th.promote, k.correct is not null and row_number() over (
             partition by k.scope, k.child_id, k.unit, k.rk, k.dk, k.correct is null
             order by k.observed_at desc, k.pos desc nulls last, k.id desc) <= th.win as w,
           -- the day's share at this level, from every marked answer that day (a passing day reaches promote_at)
           avg(k.correct::int) over (partition by k.scope, k.child_id, k.unit, k.rk, k.dk, k.day) as day_share
    from k join th on th.tenant_id = k.tenant_id
  ), r as (
    select r0.*,
           max(r0.day) filter (where r0.w) over u as latest_day,
           -- right answers in the window after this one (not at the same moment): what clears a misconception
           count(*) filter (where r0.w and r0.correct) over (u order by r0.observed_at desc)
             - count(*) filter (where r0.w and r0.correct) over (partition by r0.scope, r0.child_id, r0.unit, r0.rk,
                                                                 r0.dk, r0.observed_at) as right_after
    from r0
    window u as (partition by r0.scope, r0.child_id, r0.unit, r0.rk, r0.dk)
  ), mc as (  -- each misconception in the window: how often, and how many right answers came after its last showing
    select r.scope, r.tenant_id, r.child_id, r.unit, r.rung_code, r.difficulty, r.level_ord, r.rk, r.dk, m.code,
           count(*) as n, min(r.right_after) as cleared_by
    from r, unnest(r.misconception_codes) as m(code)
    where r.w
    group by 1, 2, 3, 4, 5, 6, 7, 8, 9, 10
  ), rep as (  -- the one still repeating: often enough, and not yet cleared
    select distinct on (mc.scope, mc.child_id, mc.unit, mc.rk, mc.dk)
           mc.scope, mc.tenant_id, mc.child_id, mc.unit, mc.rung_code, mc.difficulty, mc.level_ord, mc.rk, mc.dk,
           mc.code
    from mc, th
    where mc.n >= th.repeat_min and mc.cleared_by < th.clears
    order by mc.scope, mc.child_id, mc.unit, mc.rk, mc.dk, mc.n desc, mc.code
  ), lv as (
    select r.scope, r.tenant_id, r.child_id, r.unit, r.rung_code, r.difficulty, r.level_ord, r.rk, r.dk,
           (count(*) filter (where r.w))::int                                         as n_events,
           (count(*) filter (where r.w and r.correct))::int                           as n_correct,
           (count(*) filter (where r.w and r.correct))::numeric
             / nullif(count(*) filter (where r.w), 0)                                 as share,
           (count(distinct r.day) filter (where r.w))::int                            as days,
           (count(distinct r.seen_by) filter (where r.w))::int                        as adults,
           avg(r.correct::int) filter (where r.w and r.day = r.latest_day)            as latest_share,
           max(r.observed_at)                                                         as latest_at,
           min(r.day) filter (where r.w and r.day_share >= r.promote)                 as first_pass,  -- a passing day in the window
           max(r.day) filter (where r.correct is not null and r.day_share >= r.promote) as last_pass,   -- any passing day
           max(r.repeating)                                                           as repeating
    from (  -- the repeating misconception rides in as one more row of its unit and level, so no join is planned blind
      select r.scope, r.tenant_id, r.child_id, r.unit, r.rung_code, r.difficulty, r.level_ord, r.rk, r.dk, r.w, r.correct,
             r.day, r.seen_by, r.latest_day, r.observed_at, r.day_share, r.promote, null::text as repeating
      from r
      union all
      select rep.scope, rep.tenant_id, rep.child_id, rep.unit, rep.rung_code, rep.difficulty, rep.level_ord, rep.rk, rep.dk,
             false, null, null, null, null, null, null, null, rep.code
      from rep
    ) r
    group by 1, 2, 3, 4, 5, 6, 7, 8, 9
  ), lv2 as (  -- the latest passing day at this level or any harder one on the same rung
    select lv.*,
           greatest(lv.last_pass,
                    case when lv.level_ord is not null then
                      max(lv.last_pass) filter (where lv.level_ord is not null) over (
                        partition by lv.scope, lv.child_id, lv.unit, lv.rk order by lv.level_ord desc nulls last
                        range between unbounded preceding and 1 preceding) end) as last_pass_on
    from lv
  )
  select lv.scope, lv.tenant_id, lv.child_id, lv.unit, lv.rung_code, lv.difficulty, lv.level_ord,
         lv.n_events, lv.n_correct, lv.share, lv.days, lv.adults, lv.latest_share,
         lv.repeating,
         -- rechecked: a passing day in the window, and a passing day at least recheck_days later at this level or harder
         coalesce(lv.first_pass + th.recheck::int <= lv.last_pass_on, false)           as rechecked,
         exists (select 1 from difficulty d where d.tenant_id = lv.tenant_id and d.ord > lv.level_ord)  as harder,
         lv.latest_at,
         (select g.min_adults from child c join grade g on g.tenant_id = c.tenant_id and g.code = c.band
           where c.id = lv.child_id)                                                   as min_adults
  from lv2 lv
  join th on th.tenant_id = lv.tenant_id
$$;

create or replace function public.graph_level_window(p_child uuid default null)
returns table (scope text, tenant_id uuid, child_id uuid, unit text, rung_code text, difficulty text, level_ord int,
               n_events int, n_correct int, share numeric, days int, adults int, latest_share numeric,
               repeating text, rechecked boolean, harder boolean, latest_at timestamptz, min_adults int)
language sql stable set search_path = public as $$
  select * from public.graph_level_window(p_child, false)
$$;

create or replace function public.graph_objective_states(p_child uuid)
returns table (tenant_id uuid, child_id uuid, lo_code text, difficulty text, level_ord int, state text,
               n_events int, n_correct int, n_answers int, first_seen timestamptz, last_seen timestamptz,
               repeating_misconception text)
language sql stable set search_path = public as $$
  with seen as (  -- every answer ever under each objective and level, not only the window's
    select o.lo_code, g.difficulty, count(distinct g.answer)::int as n_answers, min(g.observed_at) as first_seen
    from graph_answer g
    join evidence_objective o on o.evidence_id = g.id
    where g.child_id = p_child and o.lo_code is not null
    group by o.lo_code, g.difficulty
  )
  select w.tenant_id, w.child_id, w.unit, w.difficulty, w.level_ord,
         public.graph_state_of(w.tenant_id, w.n_events, w.share, w.days, w.adults, w.min_adults, w.repeating,
                               w.latest_share, w.rechecked, w.harder),
         w.n_events, w.n_correct, s.n_answers, s.first_seen, w.latest_at, w.repeating
  from public.graph_level_window(p_child, true) w
  join seen s on s.lo_code = w.unit and s.difficulty is not distinct from w.difficulty
  where w.scope = 'objective'
$$;

do $$ begin
  if exists (select from pg_roles where rolname = 'app_engine') then
    grant select on evidence_objective to app_engine;
    grant execute on function public.graph_level_window(uuid, boolean), public.graph_objective_states(uuid) to app_engine;
  end if;
  if exists (select from pg_roles where rolname = 'app_web') then
    grant select on evidence_objective to app_web;
    grant execute on function public.graph_level_window(uuid, boolean), public.graph_objective_states(uuid) to app_web;
  end if;
end $$;

select internal.apply_conventions();
