-- A level's window plans the school's answers at the school's size (ADR 0156 follow-up; nightly 9 Dec 2026).
--
-- graph_level_window() is a SQL function, so its one statement is planned once with p_child as an unknown parameter.
-- `p_child is null or g.child_id = p_child` was then guessed to keep 3 of the school's answers, so the answers were
-- joined to their marks by nested loops that compared every answer with every mark (328,654 rows thrown away for 724
-- answers on a laptop copy). The levels page reads the window for the whole school on each load: 0.3-0.45 s on that
-- copy, and past the page's 8 s on CI's runner (u66 "This page could not load", nightly on plan/nightly-engine-1209,
-- 9 Dec 2026; 5.4 s on 7 Dec, 0.45 s on 8 Dec: the same rows, different guesses).
--
-- The answers are now read once, in two arms: `g.child_id = p_child`, guessed at one child's answers, and
-- `p_child is null`, which Postgres treats as a switch on the whole arm (a one-time filter) and so plans at the
-- school's full size. Every window partitions by child, so which arm runs changes no row. The set scope reads the same
-- answers instead of reading the view a second time.
--
-- Columns, rule and thresholds unchanged. On the shard-3 replay copy the new body returned exactly the old rows, for
-- the school and for a child; the school's window 0.30-0.45 s -> 0.10 s. tests/test_db_plans.py now plans the body as
-- the function runs it (a generic plan with a parameter), not with null written in.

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
  ), ans as (  -- the answers, read once: one arm for a child, one for the school, each planned at its own size
    select g.* from graph_answer g where g.child_id = p_child
    union all
    select g.* from graph_answer g where p_child is null
  ), a as (
    select 'skill'::text as scope, g.tenant_id, g.child_id, g.skill_code as unit, g.rung_code, g.difficulty,
           g.level_ord, g.correct, g.misconception_codes, g.observed_at, g.seen_by, g.day, g.pos, g.id
    from ans g
    union all
    select * from (
      select distinct on (g.answer) 'set'::text, g.tenant_id, g.child_id, g.skill_set_code, null::text, g.difficulty,
             g.level_ord, g.correct, g.misconception_codes, g.observed_at, g.seen_by, g.day, g.pos, g.id
      from ans g
      where g.skill_set_code is not null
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
