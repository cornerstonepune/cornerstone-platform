import { sql } from "@/lib/db";
import { school, today } from "@/lib/queries-coordinator";

// What the Families screen reads (School-OS F1, ADR 0143). A child's name is read through `pii.read_child`, which logs who asked, never from
// `pii.child`; a parent's phone is masked here, in the query, so the whole number never leaves the database for this page.

export type Programme = { grade: string; campus: string; setBy?: string };
export type Kid = { first: string | null; now: Programme | null; next: Programme | null };
export type FamilyLine = { id: string; relation: string | null; first: string | null; last: string | null; phone: string | null; open: boolean; kids: Kid[] };
export type Exception = { id: string; familyId: string | null; first: string; last: string; row: number | null; programme: string; reason: string; family: string | null };
export type Counts = { families: number; children: number; siblings: number; placed: number };

/** Next year: the school's earliest academic year that starts after this one ends. */
export async function nextYear(): Promise<{ id: string; label: string } | null> {
  const [y] = await sql<{ id: string; label: string }[]>`
    select n.id::text, n.label from academic_year n
    where n.tenant_id = ${school()} and n.starts_on > (select ends_on from academic_year where tenant_id = ${school()} and ${today()} between starts_on and ends_on limit 1)
    order by n.starts_on limit 1`;
  return y ?? null;
}

/** Every family with its first parent, a masked phone and its children now and next year; a family with an open exception first. */
export async function familyList(q: string, next: string | null, actor: string): Promise<FamilyLine[]> {
  return sql<FamilyLine[]>`
    with kids as (
      select fc.family_id, fc.child_id, n.first_name, n.last_name
      from family_child fc cross join lateral pii.read_child(fc.child_id, ${actor}) n
      where fc.tenant_id = ${school()}
    ),
    cur as (select id from academic_year where tenant_id = ${school()} and ${today()} between starts_on and ends_on limit 1),
    boss as (
      select distinct on (p.family_id) p.family_id, p.relation, n.first_name, n.last_name,
             case when n.phone is null then null else left(n.phone, 2) || 'xxxxxx' || right(n.phone, 2) end as phone
      from parent p join pii.parent n on n.parent_id = p.id
      where p.tenant_id = ${school()}
      order by p.family_id, p.created_at, p.id
    )
    select f.id::text, b.relation, b.first_name as first, b.last_name as last, b.phone,
           exists (select 1 from pii.family_exception e where e.family_id = f.id and e.resolved_at is null) as open,
           coalesce((
             select jsonb_agg(jsonb_build_object(
               'first', k.first_name,
               'now', (select jsonb_build_object('grade', g.name, 'campus', c.name) from year_programme y join campus c on c.id = y.campus_id
                       join grade g on g.tenant_id = y.tenant_id and g.code = y.grade_code
                       where y.child_id = k.child_id and y.academic_year_id = (select id from cur)),
               'next', (select jsonb_build_object('grade', g.name, 'campus', c.name, 'setBy', y.set_by) from year_programme y join campus c on c.id = y.campus_id
                        join grade g on g.tenant_id = y.tenant_id and g.code = y.grade_code
                        where y.child_id = k.child_id and y.academic_year_id = ${next}::uuid)
             ) order by k.first_name nulls last, k.child_id)
             from kids k where k.family_id = f.id), '[]') as kids
    from family f left join boss b on b.family_id = f.id
    where f.tenant_id = ${school()}
      and (${q} = '' or exists (select 1 from kids k where k.family_id = f.id and strpos(lower(concat_ws(' ', k.first_name, k.last_name)), lower(${q})) > 0)
           or exists (select 1 from parent p join pii.parent n on n.parent_id = p.id
                      where p.family_id = f.id and strpos(lower(concat_ws(' ', n.first_name, n.last_name)), lower(${q})) > 0))
    order by open desc,lower(b.last_name) nulls last, lower(b.first_name) nulls last, f.id`;
}

/** The exceptions still open, the oldest file row first (a child with no file row last). */
export async function openExceptions(): Promise<Exception[]> {
  return sql<Exception[]>`
    select e.id::text, e.family_id::text as "familyId", e.first_name as first, e.last_name as last, e.source_row as row, e.programme_text as programme, e.reason,
           (select n.last_name from parent p join pii.parent n on n.parent_id = p.id where p.family_id = e.family_id order by p.created_at, p.id limit 1) as family
    from pii.family_exception e
    where e.tenant_id = ${school()} and e.resolved_at is null
    order by e.source_row nulls last, e.created_at, e.id`;
}

/** The yardsticks: families, children, families with more than one child, and children with a programme for next year. */
export async function familyCounts(next: string | null): Promise<Counts> {
  const [c] = await sql<Counts[]>`
    select (select count(*) from family where tenant_id = ${school()})::int as families,
           (select count(*) from family_child where tenant_id = ${school()})::int as children,
           (select count(*) from (select 1 from family_child where tenant_id = ${school()} group by family_id having count(*) > 1) s)::int as siblings,
           (select count(*) from year_programme where tenant_id = ${school()} and academic_year_id = ${next}::uuid)::int as placed`;
  return c;
}
