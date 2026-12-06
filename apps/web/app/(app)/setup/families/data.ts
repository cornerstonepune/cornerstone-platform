import { sql } from "@/lib/db";
import { school, today } from "@/lib/queries-coordinator";

// Families (School-OS F1, ADR 0143). A child's name is read only through `pii.read_child`, which logs who asked; the exceptions carry their
// own names (`pii.family_exception`), parents' are `pii.parent`. A phone is masked here, in the database: the full number never leaves it.

export type Next = { id: string; label: string };
export type Exception = { id: string; sourceRow: number | null; first: string; last: string; familyId: string | null; familyName: string | null; reason: string; programmeText: string };
export type Kid = { first: string | null; ng: string | null; nc: string | null; xg: string | null; xc: string | null; xs: string | null };
export type FamilyLine = { id: string; relation: string | null; first: string | null; last: string | null; phone: string | null; open: boolean; kids: Kid[] };

/** The school's earliest year that starts after this year ends: the year being set up. */
export async function nextYear(): Promise<Next | null> {
  const [r] = await sql<Next[]>`
    select id::text, label from academic_year
    where tenant_id = ${school()} and starts_on > (select ends_on from academic_year where tenant_id = ${school()} and ${today()} between starts_on and ends_on limit 1)
    order by starts_on limit 1`;
  return r ?? null;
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
    with kids as (
      select fc.family_id, fc.child_id, n.first_name, n.last_name
      from family_child fc cross join lateral pii.read_child(fc.child_id, ${actor}) n
      where fc.tenant_id = ${school()}
    ), first_parent as (
      select distinct on (p.family_id) p.family_id, p.relation, pp.first_name, pp.last_name, pp.phone
      from parent p join pii.parent pp on pp.parent_id = p.id
      where p.tenant_id = ${school()}
      order by p.family_id, p.created_at, p.id
    ), this_year as (
      select id from academic_year where tenant_id = ${school()} and ${today()} between starts_on and ends_on limit 1
    )
    select f.id::text, fp.relation, fp.first_name as first, fp.last_name as last,
           case when fp.phone is null then null else left(fp.phone, 2) || 'xxxxxx' || right(fp.phone, 2) end as phone,
           exists (select 1 from pii.family_exception e where e.family_id = f.id and e.resolved_at is null) as open,
           (select coalesce(json_agg(json_build_object('first', k.first_name, 'ng', ag.name, 'nc', ac.name, 'xg', bg.name, 'xc', bc.name, 'xs', b.set_by)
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
    left join first_parent fp on fp.family_id = f.id
    where f.tenant_id = ${school()}
      and (${want} = ''
        or exists (select 1 from parent p join pii.parent pp on pp.parent_id = p.id
                   where p.family_id = f.id and strpos(lower(pp.first_name || ' ' || pp.last_name), lower(${want})) > 0)
        or exists (select 1 from kids k where k.family_id = f.id and strpos(lower(coalesce(k.first_name, '') || ' ' || coalesce(k.last_name, '')), lower(${want})) > 0))
    order by open desc, lower(fp.last_name) nulls last, lower(fp.first_name) nulls last, f.id`;
}
