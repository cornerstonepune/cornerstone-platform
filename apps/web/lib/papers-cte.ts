// The papers themselves, as every list of papers and assessments reads them: one definition (`papersCte`) and the column
// expressions it and its readers share. lib/queries-papers.ts gives them their names there (papersCte, weekSql, weekOf, setKeySql); read them through it.
import { sql } from "./db";

/** Which assessment a paper is one of, apart from its kind, class and week (goals/ui5-assessments-readable.yaml): a skill set
 *  or worksheet; none for a class's home assessments and chosen papers, which its class, week and kind already name. One
 *  definition, for the list of assessments and for the queue of answers to check. `si` and `t` are the query's aliases. */
/** A paper's week as people name it (CP-27: the column holds the week's Monday): its ISO label, "2026-W40", or an old
 *  paper's own label ("Sep W1"), which stays in its key with no date. */
export const weekExpr = (si: string, t: string) => sql`
  coalesce(to_char(coalesce(${sql(si)}.week, ${sql(t)}.week), 'IYYY-"W"IW'), ${sql(si)}.key ->> 'week', ${sql(t)}.key ->> 'week')`;

/** A `week` column's ISO label ("2026-W40"), to compare with a week as a page names it. */
export const weekLabelOf = (alias: string) => sql`to_char(${sql(alias)}.week, 'IYYY-"W"IW')`;

export const setKeyExpr = (si: string, t: string) => sql`
  case when coalesce(${sql(si)}.kind, 'earlier') in ('focus', 'custom') then null
       when ${sql(t)}.skill_set_code is null and ${sql(si)}.key ? 'areas' then 'areas:' || (${sql(si)}.key -> 'areas')::text
       else coalesce(${sql(t)}.skill_set_code, ${sql(t)}.id::text) end`;

/** A paper's one name (ADR 0333), the same on every page and at the top of the printed sheet: the name an educator gave it; else the
 *  title printed on it; else the skill and level it tests; else its worksheet's title; else the skills it was drawn on, two said and the
 *  rest counted. Its kind (Home assessment, Evaluation...) is never its name: it is said beside it. A worksheet's code only where nothing
 *  else names it (goals/ux8b-papers-named.yaml). `t` and `si` are the query's aliases for its template and its copy. */
export const paperNameExpr = (t: string, si: string) => sql`
  coalesce((select nullif(n.after ->> 'name', '') from change_log n
             where n.tenant_id = ${sql(si)}.tenant_id and n.table_name = 'assessment' and n.op = 'name'
               and n.row_id = concat_ws('~', coalesce(${sql(si)}.kind, 'earlier'), coalesce(${sql(si)}.section, (select k.section from child_now k where k.id = ${sql(si)}.child_id), ''),
                                        coalesce(${weekExpr(si, t)}, ''), coalesce(${setKeyExpr(si, t)}, ''))
             order by n.at desc, n.id desc limit 1),
           ${sql(si)}.key ->> 'title',
           (select s.name || ' · ' || ${sql(t)}.difficulty from skill s
             where s.tenant_id = ${sql(t)}.tenant_id and s.code = ${sql(t)}.skill_set_code),
           ${sql(t)}.key ->> 'title',
           (select string_agg(x.area ->> 'name', ' + ' order by x.n) filter (where x.n <= 2)
                   || case when count(*) > 2 then ' + ' || (count(*) - 2) || ' more' else '' end
              from jsonb_array_elements(${sql(si)}.key -> 'areas') with ordinality x(area, n)),
           case when ${sql(t)}.source = 'focus' then 'Home assessment' end,
           ${sql(t)}.code)`;

/** Where a reader asks for one class, week, kind or child, only those papers are worked out (live, 17 Dec 2026: every
 *  paper of the school, 586, was built with its counts, title and topics for each page, 1.8 s of CPU on a calm database,
 *  even for one assessment's dozen copies). The same four facts, said the same way, as `narrowed` (lib/queries-papers.ts)
 *  then asks of them, so the rows are the same; and a paper's `extra` is read only against papers of its own child, kind,
 *  class and week, which the scope always keeps together. */
export type PaperScope = { class?: string; week?: string; kind?: string; child?: string };

const scoped = (s: PaperScope) => sql`
    ${s.class ? sql`and coalesce(si.section, ch.section) = ${s.class}` : sql``}
    ${s.week ? sql`and ${weekExpr("si", "t")} = ${s.week}` : sql``}
    ${s.kind ? sql`and coalesce(si.kind, 'earlier') = ${s.kind}` : sql``}
    ${s.child ? sql`and si.child_id = ${s.child}::uuid` : sql``}`;

/** The papers themselves, each with its stage and counts, before any filter but `scope`. Void papers are left out. A
 *  function, not a constant: `sql` is touched only when data is asked for (lib/db.ts), never when the page is imported to build. */
export const paperRows = (scope: PaperScope = {}) => sql`
  -- the answers left out of the marks (ADR 0168), worked out once for the query: asked per paper, the view was rebuilt for
  -- every answer of every paper read (live, 10 Dec 2026: ~0.8 s of every Assessments list, more when the database is busy)
  left_out_now as materialized (select distinct item_result_id from answer_left_out),
  papers_raw as (
    select si.id, si.tenant_id, si.qr_code as qr, coalesce(si.kind, 'earlier') as kind, si.child_id, ch.roll_no, t.difficulty as level,
           -- a child's copy is at the child's grade, a spare at its class's (class_band, the one rule), and only a paper
           -- given to no class at its worksheet's (goals/ux2-one-count-one-thing.yaml)
           coalesce(si.section, ch.section) as section, si.key ->> 'title' as own_title, coalesce(ch.band, cls.band, t.band) as band, cls.band as class_band,
           ${weekExpr("si", "t")} as week,
           si.child_id is null and si.section is not null and not a.read as spare,
           coalesce(t.key ->> 'date', si.created_at::date::text) as day, si.created_at,
           coalesce(ss.name || coalesce(' · ' || t.difficulty, ''), t.key ->> 'title', drawn.title, t.code, t.batch_id,
                    si.qr_code) as title,
           case when not a.read and si.kind = 'focus' and exists (
                  select 1 from sheet_instance n where n.kind = 'focus' and n.child_id = si.child_id
                    and n.week = si.week and n.created_at > si.created_at and n.print_status <> 'void') then 'replaced'
                when not a.read then case when si.print_status = 'new' then 'made' else 'printed' end
                when a.n - a.left_out = 0 or a.waiting > 0 then 'scanned'
                when a.candidate > 0 then 'checked'
                else 'signed off' end as stage,
           a.waiting, a.right, a.scored, a.blank, a.left_out, a.n as answers,
           -- not back, and the educator's newest word on it is "away": held for later (w2_print/given.py)
           not a.read and coalesce(ab.away, false) as away,
           -- one assessment (goals/ui5-assessments-readable.yaml): a kind of paper given to a class in a week on one
           -- skill set (each child a worksheet of its own, the same skill) or on one worksheet; a class's home
           -- assessments and chosen papers for a week are one assessment, each child's drawn for them
           -- a class paper made in the maker is drawn for each child on a worksheet of its own: it is one assessment by
           -- its skills and levels, which every child's copy names (goals/ux5-papers-grouped.yaml) — it was a row a child
           ${setKeyExpr("si", "t")} as set_key, t.source = 'focus' and si.child_id is not null as drawn,
           coalesce(ss.name, t.key ->> 'title', drawn.title, t.code, t.batch_id, si.qr_code) as set_name,
           -- the subject of its questions' topics (one of them, by code, where a paper spans two)
           tk.subject_code,
           -- the topics its questions are on, and the skills' names: its skill set's, or each of its questions' own
           coalesce(tk.topics, '{}'::text[]) as topics, coalesce(tk.skill_names, '{}'::text[]) as skill_names
    from sheet_instance si
    join sheet_template t on t.id = si.sheet_template_id
    left join child_now ch on ch.id = si.child_id
    left join (select k.tenant_id, k.section, class_band(k.tenant_id, k.section) as band
               from (select distinct tenant_id, section from child_now where active) k) cls
      on cls.tenant_id = si.tenant_id and cls.section = coalesce(si.section, ch.section)
    left join skill ss on ss.tenant_id = t.tenant_id and ss.code = t.skill_set_code
    -- the newest word on each paper stands: away, or back (read once, not once a paper)
    left join (select distinct on (request ->> 'qr') request ->> 'qr' as qr, (request ->> 'away')::boolean as away
               from flow_run where flow = 'absent' order by request ->> 'qr', started_at desc, id desc) ab on ab.qr = si.qr_code
    -- a paper drawn for one child (a home assessment, a paper an educator chose) names no skill set of its own: its
    -- title is its questions' skill sets and levels, in the order they stand on the page
    -- (the condition sits inside, so a paper with a skill set never reads its questions: on the join it was read for all)
    left join lateral (
      select string_agg(x.name || ' · ' || x.difficulty, ' + ' order by x.first) as title
      from (select s.name, i.difficulty, min(o.n) as first
            from unnest(t.item_ids) with ordinality o(id, n)
            join item i on i.id = o.id
            join skill s on s.tenant_id = i.tenant_id and s.code = i.skill_set_code
            where ss.name is null
            group by s.name, i.difficulty) x
    ) drawn on true
    cross join lateral (
      select exists (select 1 from capture k where k.sheet_instance_id = si.id and k.superseded_by is null) as read,
             count(r.id)::int as n,
             count(*) filter (where r.status in ('unreadable', 'needs_teacher') and lo.item_result_id is null)::int as waiting,
             count(*) filter (where r.state = 'candidate' and lo.item_result_id is null)::int as candidate,
             count(*) filter (where r.status = 'correct' and lo.item_result_id is null)::int as right,
             count(*) filter (where r.status in ('correct', 'wrong', 'blank') and lo.item_result_id is null)::int as scored,
             count(*) filter (where r.status = 'blank' and lo.item_result_id is null)::int as blank,
             count(*) filter (where lo.item_result_id is not null)::int as left_out
      from capture k join item_result r on r.capture_id = k.id left join left_out_now lo on lo.item_result_id = r.id
      where k.sheet_instance_id = si.id and k.superseded_by is null
    ) a
    cross join lateral (
      select array_agg(distinct s.topic_code) filter (where s.topic_code is not null) as topics, array_agg(distinct s.name) as skill_names,
             min(tp.subject_code) as subject_code
      -- its questions' skill sets first, then the skills by them: one lookup for topics, names and subject, and only the
      -- paper's own skills are read, never every skill there is (ADR 0134)
      from (select array_agg(distinct i.skill_set_code) as codes from item i where i.id = any(t.item_ids)) x
      join skill s on s.tenant_id = t.tenant_id and (s.code = t.skill_set_code or s.code = any(x.codes))
      left join topic tp on tp.tenant_id = s.tenant_id and tp.code = s.topic_code
    ) tk
    where si.print_status <> 'void' ${scoped(scope)}
  ),
  -- an extra copy: a child's copy of an assessment never handed back, beside another copy of the same assessment that is
  -- read. A second batch of the same class's papers (the pack made twice) gives every child a second sheet; the read
  -- one is the child's copy and this is said apart, never counted as a second child (goals/dup_answers_listed_twice.yaml)
  papers as (
    select r.*, r.set_key is not null and r.child_id is not null and r.stage in ('made', 'printed')
           and exists (select 1 from papers_raw o
                       where o.id <> r.id and o.child_id = r.child_id and o.kind = r.kind and o.section is not distinct from r.section
                         and o.week is not distinct from r.week and o.set_key = r.set_key
                         and o.stage in ('scanned', 'checked', 'signed off')) as extra
    from papers_raw r
  )`;
