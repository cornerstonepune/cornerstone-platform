import { sql } from "@/lib/db";
import { school, today } from "@/lib/queries-coordinator";
import { ZONE } from "../care/data";

// The bus (ADR 0272): the school's routes and the children on them in a month. Reads only: the money rules are the
// database's (`transport_place_set`, `transport_charge`). Names only through `pii.read_child`.

export type Route = { id: string; name: string; stops: string; fee: number; active: boolean; riders: number };
export type Rider = {
  placeId: string;
  childId: string;
  name: string;
  grade: string | null;
  gradeName: string | null;
  route: string;
  routeId: string;
  stop: string;
  from: string; // YYYY-MM
  until: string | null; // YYYY-MM, the last month; null: until stopped
  charged: number | null; // the month's live line, null when not charged yet
  paid: boolean; // the family has paid up to and including that line's due date
};

/** Every route, active first, with how many children ride it in `month`. */
export async function routes(month: string): Promise<Route[]> {
  return sql<Route[]>`
    select r.id::text, r.name, r.stops, r.monthly_fee::float8 as fee, r.active,
           (select count(*)::int from transport_place p where p.route_id = r.id and p.from_month <= ${month + "-01"}::date
              and (p.to_month is null or p.to_month >= ${month + "-01"}::date)) as riders
    from transport_route r where r.tenant_id = ${school()}
    order by r.active desc, r.name`;
}

/** The children on a route in `month`, each with the month's charge and whether the family has paid that far. */
export async function riders(month: string, actor: string): Promise<Rider[]> {
  const rows = await sql<Omit<Rider, "name">[]>`
    select p.id::text as "placeId", p.child_id::text as "childId", g.code as grade, g.name as "gradeName", r.name as route, r.id::text as "routeId",
           p.stop, to_char(p.from_month, 'YYYY-MM') as "from", to_char(p.to_month, 'YYYY-MM') as until,
           l.amount::float8 as charged,
           coalesce(l.id is not null and exists (select 1 from fee_service_step s where s.family_id = l.family_id and s.plan_id = l.plan_id and s.service = 'transport'
             and s.due_on = l.due_on and s.paid >= s.amount), false) as paid
    from transport_place p
    join transport_route r on r.id = p.route_id
    left join lateral (select c.id, c.amount, c.family_id, c.plan_id, c.due_on from fee_charge c
                       where c.transport_place_id = p.id and c.service_month = ${month + "-01"}::date and c.kind = 'service'
                         and not exists (select 1 from fee_charge x where x.reverses = c.id) limit 1) l on true
    -- the child's grade in the month's school year: one row a place, even where two years' dates cover the month (a year
    -- without the child once gave the child one more row each, 22 Dec 2026)
    left join lateral (select g.code, g.name from academic_year y
                       join year_programme yp on yp.child_id = p.child_id and yp.academic_year_id = y.id
                       join grade g on g.tenant_id = p.tenant_id and g.code = yp.grade_code
                       where y.tenant_id = p.tenant_id and ${month + "-01"}::date between y.starts_on and y.ends_on
                       order by y.starts_on desc limit 1) g on true
    where p.tenant_id = ${school()} and p.from_month <= ${month + "-01"}::date and (p.to_month is null or p.to_month >= ${month + "-01"}::date)
    order by r.name, p.created_at, p.id`;
  if (!rows.length) return [];
  const names = new Map(
    (
      await sql<{ id: string; name: string }[]>`
        select c.id::text, btrim(n.first_name || ' ' || n.last_name) as name from child c
        cross join lateral pii.read_child(c.id, ${actor}) n
        where c.tenant_id = ${school()} and c.id in ${sql([...new Set(rows.map((r) => r.childId))])}`
    ).map((r) => [r.id, r.name]),
  );
  return rows.map((r) => ({ ...r, name: names.get(r.childId) ?? "" }));
}

/** A bus place of one of the family's children that runs now or later; `until`: the last month of one that stops. */
export type BusPlace = { child: string; route: string; stop: string; from: string; until: string | null; fee: number };
export const busOf = (family: string) => sql<BusPlace[]>`
  select p.child_id::text as child, r.name as route, p.stop, to_char(p.from_month, 'YYYY-MM') as "from", to_char(p.to_month, 'YYYY-MM') as until, r.monthly_fee::float8 as fee
  from transport_place p join transport_route r on r.id = p.route_id join family_child fc on fc.child_id = p.child_id
  where fc.family_id = ${family} and p.tenant_id = ${school()} and (p.to_month is null or (p.to_month >= p.from_month and p.to_month >= date_trunc('month', ${today()})::date))
  order by p.from_month, p.id`;

/** Children with a transport fee for the school year of `month`, not for one month of it, who are on no route that month, and what those fees come to: Fees counts
 *  their money under Transport, so this page says they are there (ADR 0330). Null when there is none. */
export async function yearlyOnly(month: string): Promise<{ year: string; children: number; sum: number } | null> {
  const [r] = await sql<{ year: string; children: number; sum: number }[]>`
    select f.year_label as year, count(distinct c.child_id)::int as children, sum(c.amount)::float8 as sum
    from fee_charge c join fee_plan f on f.id = c.plan_id
    where c.tenant_id = ${school()} and ${month + "-01"}::date between f.starts_on and f.ends_on and c.kind = 'service' and c.service_month is null
      and fee_service(c.service, c.care_booking_id, c.club_place_id, c.transport_place_id) = 'transport'
      and not exists (select 1 from fee_charge x where x.reverses = c.id)
      and not exists (select 1 from transport_place p where p.child_id = c.child_id and p.from_month <= ${month + "-01"}::date
                      and (p.to_month is null or p.to_month >= ${month + "-01"}::date))
    group by f.year_label, f.starts_on order by f.starts_on desc limit 1`;
  return r ?? null;
}

/** This month in the school's time zone, as YYYY-MM. */
export async function thisMonth(): Promise<string> {
  const [r] = await sql<{ m: string }[]>`select to_char(now() at time zone ${ZONE()}, 'YYYY-MM') as m`;
  return r.m;
}
