-- The curriculum finish line (bin/prod-bar line 15): is the curriculum in `curriculum.scope` (today maths, Grades 1-4)
-- complete ON LIVE? One row per rule: rule, failing, of, up to 5 example codes. A rule passes only when failing = 0 and
-- of > 0 (nothing to count is never done). Rows numbered 100+ are shown, not judged. Read-only, codes only: no row names a child, a parent or a member of staff.
-- Thread "Set live finish-line checks for curriculum" (13 Dec 2026). Run: psql "$URL" -At -F$'\t' -f bin/prod-bar-curriculum.sql
--
-- Words: an "objective" is a learning_objective of the scope's subject and grades, academic, not retired, and not an event
-- (its unit text is not in `curriculum.units` -> not_units: Projects, Olympiad, Pi Day ... are events, not taught units).
-- A "question" is an active item reaching that objective through item_objective. "Linked to Cambridge" = a meets or
-- partly_meets row to the scope's Cambridge framework, or a written reason `curriculum.no_statement.<code>`.
with sc as (select value -> 'grades' as grades, value ->> 'subject' as subject from config where key = 'curriculum.scope' limit 1),
grades as (select jsonb_array_elements_text(grades) as g from sc),
not_units as (select jsonb_array_elements_text(value -> 'not_units') as u from config where key = 'curriculum.units'),
fw as (select k as code, v from config c, jsonb_each(c.value) e(k, v) where c.key = 'stmt.scope' and v ->> 'subject' = (select subject from sc)),
per_level as (select (value #>> '{}')::int as n from config where key = 'curriculum.questions_per_level'),
levels as (select code from difficulty),
los as (
  select o.* from learning_objective o
  where o.subject_code = (select subject from sc) and o.band in (select g from grades) and o.kind = 'academic' and not o.retired
    and o.unit not in (select u from not_units)),
units as (select u.* from curriculum_unit u where u.subject_code = (select subject from sc) and u.grade in (select g from grades)),
qs as (
  select io.lo_code, io.difficulty, i.id, i.template, i.spec from item_objective io join item i on i.id = io.item_id
  where i.status = 'active' and io.lo_code in (select code from los)),
cam as (
  select h.lo_code, h.statement_code from objective_statement h
  where h.framework_code in (select code from fw) and h.relation in ('meets', 'partly_meets')),
reasons as (select substr(key, length('curriculum.no_statement.') + 1) as lo_code from config
  where key like 'curriculum.no_statement.%' and btrim(value #>> '{}') <> ''),
stage_sts as (
  select s.framework_code, s.code, s.text, s.items from framework_statement s join fw on fw.code = s.framework_code
  where (fw.v -> 'kinds') @> to_jsonb(s.kind)
    and s.level_code in (select jsonb_array_elements_text(c.value -> g) from config c, grades where c.key = 'stmt.band_level')
    and (fw.v -> 'levels') @> to_jsonb(s.level_code)),
held_sts as (select distinct statement_code from cam),
full_q as (
  select o.code from los o where (select n from per_level) is not null and exists (select 1 from levels) and not exists (
    select 1 from levels d where (select count(*) from qs where qs.lo_code = o.code and qs.difficulty = d.code) < (select n from per_level))),
-- the numbers a sum puts in front of the child, from its spec: a, b (and c) and the sign
nums as (
  select qs.lo_code, qs.id, qs.spec ->> 'op' as op,
    coalesce(qs.spec ->> 'a', qs.spec #>> '{numbers,a}')::numeric as a, coalesce(qs.spec ->> 'b', qs.spec #>> '{numbers,b}')::numeric as b,
    case when coalesce(qs.spec ->> 'c', qs.spec #>> '{numbers,c}') ~ '^\d+$' then coalesce(qs.spec ->> 'c', qs.spec #>> '{numbers,c}')::numeric end as c, qs.template
  from qs where coalesce(qs.spec ->> 'a', qs.spec #>> '{numbers,a}') ~ '^\d+$' and coalesce(qs.spec ->> 'b', qs.spec #>> '{numbers,b}') ~ '^\d+$'),
-- Level: the two tags found wrong on 12 Dec (curriculum map review). Times tables 2-5 and 10 means one number is 2, 3, 4,
-- 5 or 10 and the other at most 10; 2-digit x 1-digit means exactly that, and no third number. Divisions under 0496 are
-- checks of a product, not counted.
known as (
  select lo_code, template, case
    when lo_code = 'LO-G2-0492' then c is null and (
      (coalesce(op, '×') = '×' and ((a in (2, 3, 4, 5, 10) and b <= 10) or (b in (2, 3, 4, 5, 10) and a <= 10)))
      or (op = '÷' and b > 0 and a % b = 0 and ((b in (2, 3, 4, 5, 10) and a / b <= 10) or (a / b in (2, 3, 4, 5, 10) and b <= 10))))
    else c is null and ((a between 10 and 99 and b between 1 and 9) or (b between 10 and 99 and a between 1 and 9)) end as ok
  from nums where lo_code = 'LO-G2-0492' or (lo_code = 'LO-G2-0496' and coalesce(op, '×') = '×')),
r(n, rule, failing, total, examples) as (
  select 1, 'objective: sits in a unit',
    (select count(*) from los where unit_code is null), (select count(*) from los),
    (select string_agg(code, ' ' order by code) from (select code from los where unit_code is null order by code limit 5) x)
  union all select 2, 'objective: linked to Cambridge (meets or partly meets)',
    (select count(*) from los o where o.code not in (select lo_code from cam) and o.code not in (select lo_code from reasons)),
    (select count(*) from los),
    (select string_agg(code, ' ') from (select code from los o where o.code not in (select lo_code from cam)
      and o.code not in (select lo_code from reasons) order by code limit 5) x)
  union all select 3, 'objective: has a live lesson',
    (select count(*) from los o where not exists (select 1 from lesson l where l.lo_code = o.code and l.status = 'live')),
    (select count(*) from los),
    (select string_agg(code, ' ') from (select code from los o where not exists (
      select 1 from lesson l where l.lo_code = o.code and l.status = 'live') order by code limit 5) x)
  union all select 4, 'objective: at least ' || coalesce((select n from per_level)::text, '?') || ' questions at each of '
      || (select count(*) from levels) || ' levels',
    (select count(*) from los where code not in (select code from full_q)), (select count(*) from los),
    (select string_agg(code, ' ') from (select code from los where code not in (select code from full_q) order by code limit 5) x)
  union all select 5, 'cambridge: every statement of the stages taught is held by an objective',
    (select count(*) from stage_sts where code not in (select statement_code from held_sts)), (select count(*) from stage_sts),
    (select string_agg(code, ' ') from (select code from stage_sts where code not in (select statement_code from held_sts) order by code limit 5) x)
  union all select 6, 'cambridge: no statement cut at a colon (its list is stored)',
    (select count(*) from stage_sts where text ~ ':\s*$' and jsonb_array_length(items) = 0), (select count(*) from stage_sts),
    (select string_agg(code, ' ') from (select code from stage_sts where text ~ ':\s*$' and jsonb_array_length(items) = 0 order by code limit 5) x)
  union all select 7, 'objective: wording not cut at a colon',
    (select count(*) from los where title ~ ':\s*$' or coalesce(source_text, '') ~ ':\s*$'), (select count(*) from los),
    (select string_agg(code, ' ') from (select code from los where title ~ ':\s*$' or coalesce(source_text, '') ~ ':\s*$' order by code limit 5) x)
  union all select 8, 'unit: signed',
    (select count(*) from units where signed_by is null or status not in ('signed', 'live')), (select count(*) from units),
    (select string_agg(code, ' ') from (select code from units where signed_by is null or status not in ('signed', 'live') order by code limit 5) x)
  union all select 9, 'unit: no leftover unit (3+ objectives, not named after a Cambridge strand like "Counting and sequences")',
    (select count(*) from units u where (select count(*) from los where los.unit_code = u.code) < 3
      or lower(u.title) in (select lower(text) from framework_statement where framework_code in (select code from fw) and kind in ('strand', 'substrand') and text like '% and %')),
    (select count(*) from units),
    (select string_agg(code, ' ') from (select code from units u where (select count(*) from los where los.unit_code = u.code) < 3
      or lower(u.title) in (select lower(text) from framework_statement where framework_code in (select code from fw) and kind in ('strand', 'substrand') and text like '% and %') order by code limit 5) x)
  union all select 10, 'question: tag signed (no question rides a link sent back or unsigned)',
    (select count(*) from qs where not exists (select 1 from question_objective qo where qo.lo_code = qs.lo_code and qo.template = qs.template
      and qo.status = 'live' and qo.signed_by is not null)), (select count(*) from qs),
    (select string_agg(x, ' ') from (select distinct lo_code || ':' || template as x from qs where not exists (
      select 1 from question_objective qo where qo.lo_code = qs.lo_code and qo.template = qs.template and qo.status = 'live'
      and qo.signed_by is not null) order by 1 limit 5) y)
  union all select 11, 'question: level right on known cases (LO-G2-0492 tables 2-5 and 10, LO-G2-0496 2-digit x 1-digit)',
    (select count(*) from known where not ok), (select count(*) from known),
    (select string_agg(x, ' ') from (select distinct lo_code || ':' || template as x from known where not ok order by 1 limit 5) y)
  -- Level, every objective: each objective with sums states its number limits (`curriculum.limits.<code>`). Until it does,
  -- a wrong level can only be found by eye, so the objective counts as failing.
  union all select 12, 'question: every objective with sums has its number limits written',
    (select count(distinct lo_code) from nums where 'curriculum.limits.' || lo_code not in (select key from config)),
    (select count(distinct lo_code) from nums),
    (select string_agg(lo_code, ' ') from (select distinct lo_code from nums where 'curriculum.limits.' || lo_code not in (select key from config) order by 1 limit 5) x)
  union all select 13, 'whole chain: in a unit, Cambridge, live lesson, full questions',
    (select count(*) from los o where not (o.unit_code is not null and (o.code in (select lo_code from cam) or o.code in (select lo_code from reasons))
      and exists (select 1 from lesson l where l.lo_code = o.code and l.status = 'live') and o.code in (select code from full_q))),
    (select count(*) from los), null
  -- Shown, not judged: how far teaching and checking have reached. Assessed depends on what has been taught.
  union all select 101, 'info: objectives with any question',
    (select count(*) from los where code not in (select lo_code from qs)), (select count(*) from los), null
  union all select 102, 'info: objectives assessed (a confirmed answer reaches them)',
    (select count(*) from los where code not in (select io.lo_code from evidence_placed e join item_result ir on ir.id = e.item_result_id
      join item_objective io on io.item_id = ir.item_id where e.confirmed_by is not null)), (select count(*) from los), null
)
select n, rule, failing, total, coalesce(examples, '') from r order by n;
