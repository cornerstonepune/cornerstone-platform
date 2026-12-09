import { sql } from "@/lib/db";
import { school, today } from "@/lib/queries-coordinator";

// Families (School-OS F1, ADR 0143). A child's name is read only through `pii.read_child`, which logs who asked; the exceptions carry their
// own names (`pii.family_exception`), parents' are `pii.parent`. A phone is masked here, in the database: the full number never leaves it.

export type Next = { id: string; label: string };
export type Exception = { id: string; sourceRow: number | null; first: string; last: string; familyId: string | null; familyName: string | null; reason: string; programmeText: string };
export type Kid = { first: string | null; ng: string | null; nc: string | null; xg: string | null; xc: string | null; xs: string | null };
export type FamilyLine = { id: string; relation: string | null; first: string | null; last: string | null; phone: string | null; open: boolean; kids: Kid[] };

export type Child = {
  id: string; first: string; last: string; ng: string | null; nc: string | null; nd: boolean; joinedOn: string | null; intake: string | null;
  xg: string | null; xgCode: string | null; xcId: string | null; xc: string | null; xd: boolean; xs: string | null; xnote: string | null;
};
export type Parent = { id: string; relation: string; first: string; last: string; phone: string | null; email: string | null; consent: boolean };

/** The latest year that has started: in the summer gap (this year ended, next not started) it is still the year just ended. */
export async function thisYear(): Promise<{ id: string; endsOn: string } | null> {
  const [r] = await sql<{ id: string; endsOn: string }[]>`
    select id::text, ends_on::text as "endsOn" from academic_year where tenant_id = ${school()} and starts_on <= ${today()} order by starts_on desc limit 1`;
  return r ?? null;
}

/** The school's earliest year that starts after this year ends: the year being set up. */
export async function nextYear(): Promise<Next | null> {
  const [r] = await sql<Next[]>`
    select id::text, label from academic_year
    where tenant_id = ${school()} and starts_on > (select ends_on from academic_year where tenant_id = ${school()} and starts_on <= ${today()} order by starts_on desc limit 1)
    order by starts_on limit 1`;
  return r ?? null;
}

/** One family: its children (names only through `pii.read_child`, for these children), this year's and next year's programme, and its parents. */
export async function oneFamily(id: string, next: Next | null, actor: string): Promise<{ heading: string; children: Child[]; parents: Parent[] } | null> {
  const [f] = await sql<{ id: string }[]>`select id::text from family where id = ${id} and tenant_id = ${school()}`;
  if (!f) return null;
  const children = await sql<Child[]>`
    with kids as (
      select fc.child_id, n.first_name, n.last_name from family_child fc cross join lateral pii.read_child(fc.child_id, ${actor}) n
      where fc.family_id = ${id} and fc.tenant_id = ${school()}
    ), this_year as (
      select id from academic_year where tenant_id = ${school()} and starts_on <= ${today()} order by starts_on desc limit 1
    )
    select k.child_id::text as id, k.first_name as first, k.last_name as last, coalesce(ag.name, case when a.daycare then 'Daycare' end) as ng, ac.name as nc, coalesce(a.daycare, false) as nd,
           a.joined_on::text as "joinedOn", a.intake, coalesce(bg.name, case when b.daycare then 'Daycare' end) as xg, b.grade_code as "xgCode", b.campus_id::text as "xcId", bc.name as xc, coalesce(b.daycare, false) as xd,
           b.set_by as xs, b.note as xnote
    from kids k
    left join year_programme a on a.child_id = k.child_id and a.academic_year_id = (select id from this_year)
    left join grade ag on ag.tenant_id = a.tenant_id and ag.code = a.grade_code
    left join campus ac on ac.id = a.campus_id
    left join year_programme b on b.child_id = k.child_id and b.academic_year_id = ${next?.id ?? null}::uuid
    left join grade bg on bg.tenant_id = b.tenant_id and bg.code = b.grade_code
    left join campus bc on bc.id = b.campus_id
    order by k.first_name, k.child_id`;
  const parents = await sql<Parent[]>`
    select p.id::text, p.relation, pp.first_name as first, pp.last_name as last, p.message_consent as consent, pp.email,
           case when pp.phone is null then null else left(pp.phone, 2) || 'xxxxxx' || right(pp.phone, 2) end as phone
    from parent p join pii.parent pp on pp.parent_id = p.id
    where p.family_id = ${id} and p.tenant_id = ${school()}
    order by p.created_at, p.id`;
  const last = parents[0]?.last || children[0]?.last || "";
  return { heading: `${last} family`, children, parents };
}

/** What the correction form offers: the grades some programme word of the school gives (in grade order) and the campuses. */
export async function choices(): Promise<{ grades: { code: string; name: string }[]; campuses: { id: string; name: string }[] }> {
  const grades = await sql<{ code: string; name: string }[]>`
    select g.code, g.name from grade g where g.tenant_id = ${school()} and exists (select 1 from programme_word w where w.tenant_id = g.tenant_id and w.grade_code = g.code) order by g.ord`;
  const campuses = await sql<{ id: string; name: string }[]>`select id::text, name from campus where tenant_id = ${school()} order by name`;
  return { grades, campuses };
}

/** The open exceptions, oldest file row first, rows without one last. */
export async function openExceptions(): Promise<Exception[]> {
  return sql<Exception[]>`
    select e.id::text, e.source_row as "sourceRow", e.first_name as first, e.last_name as last, e.family_id::text as "familyId", e.reason,
           e.programme_text as "programmeText",
           (select pp.last_name from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = e.family_id order by p.created_at, p.id limit 1) as "familyName"
    from pii.family_exception e
    where e.tenant_id = ${school()} and e.resolved_at is null
    order by e.source_row nulls last, e.created_at`;
}

/** The numbers on Setup's card. */
export async function familyCounts(): Promise<{ families: number; open: number }> {
  const [r] = await sql<{ families: number; open: number }[]>`
    select (select count(*)::int from family where tenant_id = ${school()}) as families,
           (select count(*)::int from pii.family_exception where tenant_id = ${school()} and resolved_at is null) as open`;
  return r;
}

/** The yardsticks under the takeaway. */
export async function familyStats(next: Next | null): Promise<{ families: number; children: number; siblings: number; placed: number }> {
  const [r] = await sql<{ families: number; children: number; siblings: number; placed: number }[]>`
    select (select count(*)::int from family where tenant_id = ${school()}) as families,
           (select count(*)::int from family_child where tenant_id = ${school()}) as children,
           (select count(*)::int from (select 1 from family_child where tenant_id = ${school()} group by family_id having count(*) > 1) s) as siblings,
           (select count(*)::int from year_programme yp join family_child fc on fc.child_id = yp.child_id
            where fc.tenant_id = ${school()} and yp.academic_year_id = ${next?.id ?? null}::uuid) as placed`;
  return r;
}

/** Every family with its first parent, masked phone and children now and next year; families with an open exception first, then by the first parent's name. */
export async function familyList(q: string, next: Next | null, actor: string): Promise<FamilyLine[]> {
  const want = q.trim();
  return sql<FamilyLine[]>`
    with found as (select c from pii.find_children(${school()}, ${want}, ${actor}) c),
    shown as (
      select f.id from family f
      where f.tenant_id = ${school()}
        and (${want} = ''
          or exists (select 1 from parent p join pii.parent pp on pp.parent_id = p.id
                     where p.family_id = f.id and strpos(lower(pp.first_name || ' ' || pp.last_name), lower(${want})) > 0)
          or exists (select 1 from family_child fc where fc.family_id = f.id and fc.child_id in (select c from found)))
    ), shown_kids as materialized (
      select fc.family_id, fc.child_id from family_child fc where fc.family_id in (select id from shown)
    ), kids as (
      select k.family_id, k.child_id, n.first_name, n.last_name from shown_kids k cross join lateral pii.read_child(k.child_id, ${actor}) n
    ), first_parent as (
      select distinct on (p.family_id) p.family_id, p.relation, pp.first_name, pp.last_name, pp.phone
      from parent p join pii.parent pp on pp.parent_id = p.id
      where p.tenant_id = ${school()}
      order by p.family_id, p.created_at, p.id
    ), this_year as (
      select id from academic_year where tenant_id = ${school()} and starts_on <= ${today()} order by starts_on desc limit 1
    )
    select f.id::text, fp.relation, fp.first_name as first, fp.last_name as last,
           case when fp.phone is null then null else left(fp.phone, 2) || 'xxxxxx' || right(fp.phone, 2) end as phone,
           exists (select 1 from pii.family_exception e where e.family_id = f.id and e.resolved_at is null) as open,
           (select coalesce(json_agg(json_build_object('first', k.first_name, 'ng', coalesce(ag.name, case when a.daycare then 'Daycare' end), 'nc', ac.name, 'xg', coalesce(bg.name, case when b.daycare then 'Daycare' end), 'xc', bc.name, 'xs', b.set_by)
                                     order by k.first_name, k.child_id), '[]'::json)
            from kids k
            left join year_programme a on a.child_id = k.child_id and a.academic_year_id = (select id from this_year)
            left join grade ag on ag.tenant_id = a.tenant_id and ag.code = a.grade_code
            left join campus ac on ac.id = a.campus_id
            left join year_programme b on b.child_id = k.child_id and b.academic_year_id = ${next?.id ?? null}::uuid
            left join grade bg on bg.tenant_id = b.tenant_id and bg.code = b.grade_code
            left join campus bc on bc.id = b.campus_id
            where k.family_id = f.id) as kids
    from family f
    join shown s on s.id = f.id
    left join first_parent fp on fp.family_id = f.id
    order by open desc, lower(fp.last_name) nulls last, lower(fp.first_name) nulls last, f.id`;
}
