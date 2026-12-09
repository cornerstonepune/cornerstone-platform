-- A level's window reads each answer once (ADR 0156, issue #1102).
--
-- graph_level_window() gave each unit and level its latest share, its repeating misconception and whether it was
-- rechecked through correlated sub-selects over every answer in the school, once per output row: the work grew with
-- the square of the answers. 3,600 answers took 5.0 s; the levels page, and Today's count of levels to review, read it
-- with no child given on every load (5.1 s in the nightly, 7 Dec 2026).
--
-- The same three figures now come from one pass: window functions over the answers (the latest day, the right answers
-- after each one, the day's share), one grouping per unit and level, and the harder levels' latest passing day from a
-- window over those groups. Nothing joins two intermediate results on a guess of their size. The repeating
-- misconception rides into the grouping as one more row, because a join between two CTEs is planned at a guessed size
-- of one row and became a nested loop (33 s at 90,000 answers).
--
-- The columns, the rule and every threshold (config rows) are unchanged. On nine generated answer sets of different
-- shapes (ties in time, levels with no difficulty, answers counted in two units, another window and recheck) the new
-- body returned exactly the old one's rows; 3,600 answers 5.0 s -> 0.18 s; 90,000 answers ~3 s (the old body did not
-- finish). tests/test_db_plans.py keeps the shape: no part of the plan reads an intermediate result again per row.
--
-- Rechecked, said as days: a passing day in the window at this level, and a passing day at least recheck_days later at
-- this level or a harder one. That pair exists exactly when the earliest such window day plus recheck_days is on or
-- before the latest passing day at this level or harder, which is what is computed.

create or replace function public.graph_level_window(p_child uuid default null)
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
  ), a as (
    select 'skill'::text as scope, g.tenant_id, g.child_id, g.skill_code as unit, g.rung_code, g.difficulty,
           g.level_ord, g.correct, g.misconception_codes, g.observed_at, g.seen_by, g.day, g.pos, g.id
    from graph_answer g
    where p_child is null or g.child_id = p_child
    union all
    select * from (
      select distinct on (g.answer) 'set'::text, g.tenant_id, g.child_id, g.skill_set_code, null::text, g.difficulty,
             g.level_ord, g.correct, g.misconception_codes, g.observed_at, g.seen_by, g.day, g.pos, g.id
      from graph_answer g
      where g.skill_set_code is not null and (p_child is null or g.child_id = p_child)
      order by g.answer, g.id
    ) s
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
