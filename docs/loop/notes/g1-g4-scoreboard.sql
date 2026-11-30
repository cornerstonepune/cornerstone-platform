-- The Grades 1–4 scoreboard (docs/loop/notes/g1-g4-consolidation-brief.md, section 4). Read-only; run on live or a test copy.
-- One row per check: id, what it counts, value today, target. Target 0 unless the row says otherwise.
-- E3 and V1 read what migration 20270223090000 (ADR 0125) adds; run them once it is applied.
-- "Academic" = kind 'academic': routines (96) and one character row are kept out of the map on purpose.
with lo as (
  select * from learning_objective
  where band in ('G1','G2','G3','G4') and not retired and kind = 'academic'
), homes as (
  select lo.code, count(l.skill_code) n
  from lo left join learning_objective_skill l on l.lo_code = lo.code group by lo.code
), act as (
  select * from activity where band in ('G1','G2','G3','G4')
)
select * from (values
  ('H1', 'objectives with no topic',                        (select count(*) from lo where topic_code is null), 0),
  ('H2', 'objectives with two or more homes (skills)',      (select count(*) from homes where n > 1), 0),
  ('H3', 'objectives with no home',                         (select count(*) from homes where n = 0), 0),
  ('H4', 'objectives with no subject code',                 (select count(*) from lo where subject_code is null), 0),
  ('H5', 'objectives with no activity',                     (select count(*) from lo where not exists
            (select 1 from activity_objective ao where ao.lo_code = lo.code)), 0),
  ('H6', 'activities with no objective',                    (select count(*) from act where not exists
            (select 1 from activity_objective ao where ao.activity_code = act.code)), 0),
  ('H7', 'question sets with no objective',                 (select count(*) from skill where lo_code is null), 0),
  ('H8', 'objectives with no NCF line (any relation)',      (select count(*) from lo where not exists
            (select 1 from objective_statement os where os.lo_code = lo.code and os.framework_code = 'NCF-SE-2023')), 0),
  ('H9', 'same words twice in one grade and subject',       (select coalesce(sum(c - 1), 0) from
            (select count(*) c from lo group by band, subject_code, lower(btrim(title)) having count(*) > 1) d), 0),
  ('H10', 'same words in two grades',                       (select coalesce(sum(c - 1), 0) from
            (select count(*) c from lo group by subject_code, lower(btrim(title)) having count(*) > 1) d), 0),
  ('H11', 'wording with a banned word',                     (select count(*) from lo where title ~*
            '\m(understands?|knows?|learns?|appreciates?|aware of|exposed to|develops?|encourages?|borrow(s|ing)?|teachers?)\M'), 0),
  ('H12', 'wording not starting "The child"',               (select count(*) from lo where title !~* '^the child'), 0),
  ('E1', 'evidence marks (must not fall)',                  (select count(*) from evidence_event), 1862),
  ('E2', 'evidence skill codes (each must map to one home)', (select count(distinct skill_code) from evidence_event), 12),
  ('E3', 'marks on a skill retired with no pointer (kept, never refused: give the skill a pointer)', (select count(*)
            from evidence_event e join registry_skill s on s.tenant_id = e.tenant_id and s.code = e.skill_code
            where s.retire_reason is not null and s.replaced_by is null), 0),
  ('V1', 'rows on a switched-on topic with no maker and checker or person (a guard was bypassed)', (select count(*)
            from config b join config c on c.tenant_id = b.tenant_id and c.key = 'rebuild.topics',
                 internal.rebuild_pairs(b.value, c.value) pr, internal.unclean(b.tenant_id, pr.band, pr.topic) u
            where b.key = 'rebuild.bands' and u.problem = 'no maker and checker or person'), 0)
) as t(id, checks, today, target)
order by id;
