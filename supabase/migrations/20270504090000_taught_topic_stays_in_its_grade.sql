-- A topic marked taught for a class is said of the skills of the class's own grade and the grades below it, never of a
-- higher grade's (ADR 0253, open item; Nimish 17 Dec 2026: "finish these things").
--
-- `say_taught` with no skill said "taught" of every skill in the topic, whatever its grade: a youngest class marked
-- Multiplication taught and was then taught the top grade's column multiplication too, so its papers, the question
-- bank's "taught" counts and Make's topic shortcut could reach skills the class has never met. A lower grade's skill is
-- the ground the class's own stands on, so it stays said. "Not taught" is still said of every skill in the topic: taking
-- a word back can never put a skill in front of a class. A skill named on its own is said as before. A skill with no
-- grade, or a class whose grade is not known, keeps the old reading (every skill).

create or replace function public.say_taught(tenant uuid, section text, topic text, skill text, taught boolean,
                                             said_by text) returns integer
language sql security definer set search_path = public as $$
  with cls as (
    select sc.id from school_class sc join academic_year y on y.id = sc.academic_year_id
    where sc.tenant_id = $1 and sc.label = $2
      and exists (select 1 from enrolment e join child c on c.id = e.child_id and c.active
                  where e.class_id = sc.id and e.to_date is null)
    order by y.starts_on desc limit 1
  ), own as (
    select grade_ord($1, class_band($1, $2)) as ord
  ), said as (
    select s.code from skill s, own
    where s.tenant_id = $1 and s.topic_code = $3
      and ($4 is null or s.code = $4)
      and ($4 is not null or not $5 or s.grade is null or own.ord is null or grade_ord($1, s.grade) <= own.ord)
  ), done as (
    update school_class sc set taught = sc.taught || (
      select jsonb_object_agg(code, jsonb_build_object('taught', $5, 'by', $6, 'at', now())) from said)
    where sc.id = (select id from cls) and exists (select 1 from said)
    returning 1
  )
  select case when exists (select 1 from done) then (select count(*)::int from said) else 0 end
$$;
