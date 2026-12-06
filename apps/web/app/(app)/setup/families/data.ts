import { sql } from "@/lib/db";
import { school, today } from "@/lib/queries-coordinator";

export type Exception = { id: string; child: string; row: number | null; familyId: string | null; family: string | null; reason: string; programme: string };
export type FamilyLine = {
  id: string;
  first: string;
  last: string;
  relation: string;
  phone: string | null;
  open: boolean;
  children: { first: string; now: string | null; next: string | null; nextBy: string | null }[];
};

/** The school's earliest year that starts after this one (this year as `schoolFacts` finds it). */
export async function nextYear(): Promise<{ id: string; label: string } | null> {
  const [y] = await sql<{ id: string; label: string }[]>`
    select id::text, label from academic_year
    where tenant_id = ${school()} and starts_on > (select ends_on from academic_year where tenant_id = ${school()} and ${today()} between starts_on and ends_on limit 1)
    order by starts_on limit 1`;
  return y ?? null;
}

/** Open exceptions, oldest file row first (no row last), with the family's first parent's last name. */
export async function openExceptions(): Promise<Exception[]> {
  return sql<Exception[]>`
    select e.id::text, btrim(e.first_name || ' ' || e.last_name) as child, e.source_row as row, e.family_id::text as "familyId",
           (select pp.last_name from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = e.family_id order by p.created_at limit 1) as family,
           e.reason, e.programme_text as programme
    from pii.family_exception e
    where e.tenant_id = ${school()} and e.resolved_at is null
    order by e.source_row nulls last, e.created_at`;
}

/** Every family with its first parent, the phone masked in the database (the full number never leaves it), its children now and next year. */
export async function familyList(q: string | undefined, next: string | null): Promise<FamilyLine[]> {
  const text = q?.trim().toLowerCase();
  const match = text
    ? sql`and (position(${text} in lower(fp.first_name || ' ' || fp.last_name)) > 0 or exists (
        select 1 from family_child fc2 join pii.child pc2 on pc2.child_id = fc2.child_id
        where fc2.family_id = f.id and position(${text} in lower(pc2.first_name || ' ' || pc2.last_name)) > 0
      ) or exists (
        select 1 from parent p2 join pii.parent pp2 on pp2.parent_id = p2.id
        where p2.family_id = f.id and position(${text} in lower(pp2.first_name || ' ' || pp2.last_name)) > 0))`
    : sql``;
  return sql<FamilyLine[]>`
    select f.id::text, fp.first_name as first, fp.last_name as last, fp.relation,
           case when fp.phone is null then null else left(fp.phone, 2) || 'xxxxxx' || right(fp.phone, 2) end as phone,
           exists (select 1 from pii.family_exception e where e.family_id = f.id and e.resolved_at is null) as open,
           (select coalesce(json_agg(json_build_object('first', pc.first_name, 'now', cg.name || ' ' || cc.name, 'next', ng.name || ' ' || nc.name, 'nextBy', nx.set_by) order by pc.first_name), '[]'::json)
              from family_child fc
              join pii.child pc on pc.child_id = fc.child_id
              left join year_programme cur on cur.child_id = fc.child_id and cur.academic_year_id = (select id from academic_year where tenant_id = ${school()} and ${today()} between starts_on and ends_on limit 1)
              left join campus cc on cc.id = cur.campus_id
              left join grade cg on cg.tenant_id = cur.tenant_id and cg.code = cur.grade_code
              left join year_programme nx on nx.child_id = fc.child_id and nx.academic_year_id = ${next}::uuid
              left join campus nc on nc.id = nx.campus_id
              left join grade ng on ng.tenant_id = nx.tenant_id and ng.code = nx.grade_code
             where fc.family_id = f.id) as children
    from family f
    join lateral (select p.relation, pp.first_name, pp.last_name, pp.phone from parent p join pii.parent pp on pp.parent_id = p.id where p.family_id = f.id order by p.created_at limit 1) fp on true
    where f.tenant_id = ${school()} ${match}
    order by open desc, lower(fp.first_name), lower(fp.last_name)`;
}

/** The yardsticks: families, children in them, families with brothers or sisters, children with a programme next year, and the open exceptions. */
export async function familyCounts(next: string | null) {
  const [r] = await sql<{ families: number; children: number; siblings: number; placed: number; open: number }[]>`
    select (select count(*)::int from family where tenant_id = ${school()}) as families,
           (select count(*)::int from family_child where tenant_id = ${school()}) as children,
           (select count(*)::int from (select 1 from family_child where tenant_id = ${school()} group by family_id having count(*) > 1) s) as siblings,
           (select count(*)::int from year_programme where tenant_id = ${school()} and academic_year_id = ${next}::uuid and child_id in (select child_id from family_child)) as placed,
           (select count(*)::int from pii.family_exception where tenant_id = ${school()} and resolved_at is null) as open`;
  return r;
}
