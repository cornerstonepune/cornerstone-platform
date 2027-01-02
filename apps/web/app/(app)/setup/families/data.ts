import { FEE_SERVICES, type FeeService } from "@/lib/fee-services";
import { sql } from "@/lib/db";
import { school, today } from "@/lib/queries-coordinator";

// Families (School-OS F1, ADR 0143). A child's name is read only through `pii.read_child`, which logs who asked; the exceptions carry their
// own names (`pii.family_exception`), parents' are `pii.parent`. The office page shows full phones (ADR 0187): it is only for holders of the `families` right.

export type Next = { id: string; label: string };
export type Exception = { id: string; sourceRow: number | null; first: string; last: string; familyId: string | null; familyName: string | null; reason: string; programmeText: string };
export type Kid = { id: string; first: string | null; ng: string | null; ngc: string | null; nc: string | null; xg: string | null; xgc: string | null; xc: string | null; xs: string | null; nd?: boolean; xd?: boolean; dayOnly?: boolean; born: boolean; /** "new": admitted this year (ADR 0230) */ intake: string | null };
export type Who = { id?: string | null; relation: string | null; first: string | null; last: string | null; phone: string | null; email?: string | null };
/** A fee year of one family: what is billed, paid and left, and the date of the oldest step already past its date and unpaid (ISO), or null. */
/** One family's fee year: `late` is what is unpaid on steps already due (a part of `balance`; the rest falls due later). */
export type Money = { owed: number; paid: number; balance: number; late: number; lateSince: string | null };
/** The same for one thing the year charges: school fees, transport, daycare or clubs (ADR 0296). */
export type ServiceMoney = Money & { plan: string; service: FeeService };
export type Plan = { id: string; label: string };
export type FamilyLine = {
  /** the family's name, the one rule (ADR 0271, `pii.family_name`): the children's surname, else the first parent's */
  id: string; name: string | null; parents: Who[]; kids: Kid[]; only: string[]; money: Record<string, Money>; services: ServiceMoney[]; daycare: { first: string; hours: number }[]; clubs: { first: string; name: string }[]; tickets: Record<string, number>;
};
export type Ticket = { family: string; kind: string; n: number };

export type Child = {
  no: number; id: string; first: string; last: string; ng: string | null; ngCode: string | null; nc: string | null; nd: boolean; joinedOn: string | null; intake: string | null;
  xg: string | null; xgCode: string | null; xcId: string | null; xc: string | null; xd: boolean; xs: string | null; xnote: string | null;
  /** a birthday is on record (pii.child_birthday_known): without one the child has no daycare rate (ADR 0248) */
  born: boolean;
};
export type Parent = { id: string; relation: string; first: string; last: string; phone: string | null; email: string | null };

/** The school's earliest year that starts after this year ends: the year being set up. */
export async function nextYear(): Promise<Next | null> {
  const [r] = await sql<Next[]>`
    select id::text, label from academic_year
    where tenant_id = ${school()} and starts_on > (select ends_on from academic_year where tenant_id = ${school()} and starts_on <= ${today()} order by starts_on desc limit 1)
    order by starts_on limit 1`;
  return r ?? null;
}

/** One family: its children (names only through `pii.read_child`, for these children), this year's and next year's programme, and its parents. */
export async function oneFamily(id: string, next: Next | null, actor: string): Promise<{ heading: string; no: number; children: Child[]; parents: Parent[] } | null> {
  const [f] = await sql<{ no: number }[]>`select no from family where id = ${id} and tenant_id = ${school()}`;
  if (!f) return null;
  const children = await sql<Child[]>`
    with kids as (
      select fc.child_id, n.first_name, n.last_name from family_child fc cross join lateral pii.read_child(fc.child_id, ${actor}) n
      where fc.family_id = ${id} and fc.tenant_id = ${school()}
    ), this_year as (
      select id from academic_year where tenant_id = ${school()} and starts_on <= ${today()} order by starts_on desc limit 1
    )
    select k.child_id::text as id, me.no, k.first_name as first, k.last_name as last, ag.name as ng, a.grade_code as "ngCode", ac.name as nc, coalesce(a.daycare, false) as nd,
           a.joined_on::text as "joinedOn", a.intake, bg.name as xg, b.grade_code as "xgCode", b.campus_id::text as "xcId", bc.name as xc, coalesce(b.daycare, false) as xd,
           b.set_by as xs, b.note as xnote, pii.child_birthday_known(${school()}, k.child_id) as born
    from kids k join child me on me.id = k.child_id
    left join year_programme a on a.child_id = k.child_id and a.academic_year_id = (select id from this_year)
    left join grade ag on ag.tenant_id = a.tenant_id and ag.code = a.grade_code
    left join campus ac on ac.id = a.campus_id
    left join year_programme b on b.child_id = k.child_id and b.academic_year_id = ${next?.id ?? null}::uuid
    left join grade bg on bg.tenant_id = b.tenant_id and bg.code = b.grade_code
    left join campus bc on bc.id = b.campus_id
    order by k.first_name, k.child_id`;
  const parents = await sql<Parent[]>`
    select p.id::text, p.relation, pp.first_name as first, pp.last_name as last, pp.email, pp.phone
    from parent p join pii.parent pp on pp.parent_id = p.id
    where p.family_id = ${id} and p.tenant_id = ${school()}
    order by p.created_at, p.id`;
  // the one rule for a family's name (ADR 0271): the children's surname, else the first parent's
  const [{ name }] = await sql<{ name: string | null }[]>`select nullif(pii.family_name(${id}::uuid), '') as name`;
  return { heading: `${name || parents[0]?.last || children[0]?.last || ""} family`, no: f.no, children, parents };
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
           pii.family_name(e.family_id) as "familyName"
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

/** The two newest fee years, oldest first (the page's two money columns). */
export async function feePlans(): Promise<Plan[]> {
  const r = await sql<Plan[]>`select id::text, year_label as label from fee_plan where tenant_id = ${school()} order by starts_on desc limit 2`;
  return r.reverse();
}

/** The unanswered requests the signed-in office may see (none whose ticket is closed), by family and kind: through the database's own door (`pii.office_requests`, which applies who may read a grievance and logs the read). */
export async function openTickets(actor: string): Promise<Ticket[]> {
  return sql<Ticket[]>`select family_id::text as family, kind, count(*)::int as n from pii.office_requests(${actor}) q where q.answered_at is null
    and not exists (select 1 from public.my_tickets() t where t.request_id = q.id and t.state = 'resolved') group by family_id, kind`;
}

/** Everything one family asked that the signed-in office may see, newest first, answered or not, each with its ticket when they may open it: the
 *  database's own door (`pii.office_requests`, which applies who may read a complaint and logs the read). `office`: written down here for the
 *  parent (`pii.raise_request`, ADR 0308), not sent by them. */
export type Asked = { id: string; type: string | null; body: string; at: string; who: string; office: boolean; answer: string | null; answered: string | null; ticket: string | null; due: Date | null; replied: Date | null; state: "open" | "resolved" | null };
export async function familyAsked(family: string, actor: string): Promise<Asked[]> {
  return sql<Asked[]>`
    with z as (select value #>> '{}' as zone from config where tenant_id = ${school()} and key = 'school.time_zone')
    select r.id::text, coalesce(t.type_label, case r.kind when 'absence' then 'Absence' when 'grievance' then 'Complaint' else 'Question' end) as type, r.body,
           to_char(r.created_at at time zone z.zone, 'YYYY-MM-DD"T"HH24:MI:SS') as at, r.parent_first_name as who, r.channel = 'outside' as office, r.answer,
           (r.answered_at at time zone z.zone)::date::text as answered, t.id::text as ticket, t.reply_due as due, t.replied_at as replied, t.state
    from z, pii.office_requests(${actor}) r
    left join public.my_tickets() t on t.request_id = r.id
    where r.family_id = ${family} order by r.created_at desc, r.id`;
}

/** What each family owes, has paid and is late with, for each thing a year charges (ADR 0296). */
async function serviceMoney(ids: readonly string[], plans: readonly string[]): Promise<(ServiceMoney & { family: string })[]> {
  if (!ids.length || !plans.length) return [];
  return sql<(ServiceMoney & { family: string })[]>`
    select s.family_id::text as family, s.plan_id::text as plan, s.service, sum(s.amount)::float8 as owed, sum(s.paid)::float8 as paid, sum(s.amount - s.paid)::float8 as balance,
           coalesce(sum(s.amount - s.paid) filter (where s.due_on <= ${today()} and s.amount > s.paid), 0)::float8 as late,
           (min(s.due_on) filter (where s.due_on <= ${today()} and s.amount > s.paid))::text as "lateSince"
    from fee_service_step s where s.family_id in ${sql(ids)} and s.plan_id in ${sql(plans)}
    group by s.family_id, s.plan_id, s.service having sum(s.amount) <> 0 or sum(s.paid) <> 0`;
}

/** School fees first, as every page lists them. */
const inOrder = (money: readonly ServiceMoney[] = []) => FEE_SERVICES.flatMap((service) => money.filter((s) => s.service === service));

/** A family as far as what waits with it goes (`waitsOf`). */
export type Asking = { id: string; parents: { id?: string | null; phone: string | null }[]; kids: Pick<Kid, "id" | "intake">[]; services: ServiceMoney[]; tickets: Record<string, number> };
/** Every family so, for My day: its own name and no child's, so opening My day leaves no line in the access log. Questions are not read here. */
export async function familiesAsking(): Promise<(Asking & { name: string | null })[]> {
  const plans = (await feePlans()).map((p) => p.id);
  const lines = await sql<(Omit<Asking, "services" | "tickets"> & { name: string | null })[]>`
    select f.id::text, nullif(pii.family_name(f.id), '') as name,
           coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'phone', pp.phone) order by p.created_at, p.id) from parent p join pii.parent pp on pp.parent_id = p.id
                     where p.family_id = f.id and nullif(concat(pp.first_name, pp.last_name), '') is not null), '[]'::jsonb) as parents,
           coalesce((select jsonb_agg(jsonb_build_object('id', fc.child_id, 'intake', y.intake) order by fc.child_id) from family_child fc
                     left join year_programme y on y.child_id = fc.child_id and y.academic_year_id = (select id from academic_year where tenant_id = ${school()} and starts_on <= ${today()} order by starts_on desc limit 1)
                     where fc.family_id = f.id), '[]'::jsonb) as kids
    from family f where f.tenant_id = ${school()} order by 2, 1`;
  const money = Map.groupBy(await serviceMoney(lines.map((f) => f.id), plans), (r) => r.family);
  return lines.map((f) => ({ ...f, services: inOrder(money.get(f.id)), tickets: {} }));
}

/** Every family, sorted by the first parent's name: one query for each concern, joined here by family. A search matches a parent's name, a phone number (only when the query is one) or a child. A daycare-only child is read whether or not its exception is resolved. */
export async function familyList(q: string, next: Next | null, plans: Plan[], tickets: Ticket[], actor: string, one?: string | readonly string[]): Promise<FamilyLine[]> {
  const want = q.trim();
  const these = one === undefined ? null : [one].flat();
  if (these && !these.length) return [];
  // phone digits are matched only when the query is itself a phone number (digits, spaces, + ( ) -), never the digits inside a word
  const digits = /^[\d\s+()-]+$/.test(want) ? want.replace(/\D/g, "") : "";
  const parents = await sql<(Who & { family: string })[]>`
    with found as (select c from pii.find_children(${school()}, ${want}, ${actor}) c)
    select f.id::text as family, p.id::text, p.relation, pp.first_name as first, pp.last_name as last, pp.phone, pp.email
    from family f
    left join parent p on p.family_id = f.id
    left join pii.parent pp on pp.parent_id = p.id
    where f.tenant_id = ${school()}
      -- these families only: a family's page, and the daycare list, read the same lines as its row on Families
      ${these ? sql`and f.id in ${sql(these)}` : sql``}
      and (${want} = ''
        or exists (select 1 from parent p2 join pii.parent q2 on q2.parent_id = p2.id
                   where p2.family_id = f.id and (strpos(lower(q2.first_name || ' ' || q2.last_name), lower(${want})) > 0
                     or (length(${digits}) >= 3 and strpos(regexp_replace(coalesce(q2.phone, ''), '\\D', '', 'g'), ${digits}) > 0)))
        or exists (select 1 from family_child fc where fc.family_id = f.id and fc.child_id in (select c from found)))
    order by f.id, p.created_at, p.id`;
  const ids = [...new Set(parents.map((p) => p.family))];
  if (!ids.length) return [];
  const planIds = plans.map((p) => p.id);
  const [names, kids, only, money, services, daycare, clubs] = await Promise.all([
    sql<{ family: string; name: string | null }[]>`select id::text as family, nullif(pii.family_name(id), '') as name from family where id in ${sql(ids)}`,
    sql<(Kid & { family: string })[]>`
      select fc.family_id::text as family, fc.child_id::text as id, n.first_name as first, ag.name as ng, ag.code as ngc, ac.name as nc, bg.name as xg, bg.code as xgc, bc.name as xc, b.set_by as xs,
             coalesce(a.daycare, false) as nd, coalesce(b.daycare, false) as xd, pii.child_birthday_known(fc.tenant_id, fc.child_id) as born, a.intake
      from family_child fc cross join lateral pii.read_child(fc.child_id, ${actor}) n
      left join year_programme a on a.child_id = fc.child_id and a.academic_year_id = (select id from academic_year where tenant_id = ${school()} and starts_on <= ${today()} order by starts_on desc limit 1)
      left join grade ag on ag.tenant_id = a.tenant_id and ag.code = a.grade_code
      left join campus ac on ac.id = a.campus_id
      left join year_programme b on b.child_id = fc.child_id and b.academic_year_id = ${next?.id ?? null}::uuid
      left join grade bg on bg.tenant_id = b.tenant_id and bg.code = b.grade_code
      left join campus bc on bc.id = b.campus_id
      where fc.family_id in ${sql(ids)}
      order by fc.family_id, n.first_name, fc.child_id`,
    sql<{ family: string; first: string }[]>`
      select family_id::text as family, first_name as first from pii.family_exception
      where tenant_id = ${school()} and reason = 'daycare_only' and family_id in ${sql(ids)} order by source_row nulls last, created_at`,
    planIds.length
      ? sql<{ family: string; plan: string; owed: string; paid: string; balance: string; late: string; lateSince: string | null }[]>`
          select a.family_id::text as family, a.plan_id::text as plan, a.owed::text, a.paid::text, a.balance::text,
                 coalesce(l.late, 0)::text as late, l.since::text as "lateSince"
          from fee_year_account a
          left join lateral (
            -- the steps already due and not fully paid: how much is late, and since when (the oldest such step)
            select sum(s.amount - s.paid) as late, min(s.due_on) as since from fee_due_step s
            where s.family_id = a.family_id and s.plan_id = a.plan_id and s.due_on <= ${today()} and s.amount > s.paid
          ) l on true
          where a.family_id in ${sql(ids)} and a.plan_id in ${sql(planIds)}`
      : Promise.resolve([]),
    serviceMoney(ids, planIds),
    sql<{ family: string; first: string; hours: string }[]>`
      select fc.family_id::text as family, n.first_name as first, b.hours_a_day::text as hours
      from care_booking b join family_child fc on fc.child_id = b.child_id cross join lateral pii.read_child(fc.child_id, ${actor}) n
      where fc.family_id in ${sql(ids)} and b.status = 'booked'
        -- this month's booking, else next month's once booked (ADR 0248 item 6: January's bookings show in late December)
        and b.month = coalesce((select min(y.month) from care_booking y where y.child_id = b.child_id and y.status = 'booked'
                                  and y.version = (select max(version) from care_booking z where z.child_id = y.child_id and z.month = y.month)
                                  and y.month in (date_trunc('month', ${today()})::date, (date_trunc('month', ${today()}) + interval '1 month')::date)), date_trunc('month', ${today()})::date)
        and b.version = (select max(version) from care_booking x where x.child_id = b.child_id and x.month = b.month)`,
    sql<{ family: string; first: string; name: string }[]>`
      select fc.family_id::text as family, n.first_name as first, c.name from club_place cp join club c on c.id = cp.club_id join family_child fc on fc.child_id = cp.child_id
        cross join lateral pii.read_child(fc.child_id, ${actor}) n
      where fc.family_id in ${sql(ids)} and cp.from_month <= (date_trunc('month', ${today()}) + interval '1 month')::date and (cp.to_month is null or cp.to_month >= greatest(cp.from_month, date_trunc('month', ${today()})::date))`,
  ]);
  const by = <T extends { family: string }>(rows: T[]) => Map.groupBy(rows, (r) => r.family);
  const [K, O, D, C, T, P, S] = [by(kids), by(only), by(daycare), by(clubs), by(tickets), by(parents), by(services)];
  const N = new Map(names.map((n) => [n.family, n.name]));
  return ids
    .map((id): FamilyLine => ({
      id,
      name: N.get(id) ?? null,
      parents: (P.get(id) ?? []).filter((p) => p.first || p.last),
      // a daycare-only child the office has since added to the record is that child, not a second one: its line is the record's,
      // marked daycare only; a name the record still lacks stays a line of its own
      ...(() => {
        const day = new Set((O.get(id) ?? []).map((o) => o.first.trim().toLowerCase()));
        const kids = (K.get(id) ?? []).map((k) => ({ ...k, dayOnly: !k.ngc && (!!k.nd || day.has((k.first ?? "").trim().toLowerCase())) }));
        const held = new Set(kids.map((k) => (k.first ?? "").trim().toLowerCase()));
        return { kids, only: (O.get(id) ?? []).map((o) => o.first).filter((n) => !held.has(n.trim().toLowerCase())) };
      })(),
      money: Object.fromEntries(money.filter((m) => m.family === id).map((m) => [m.plan, { owed: Number(m.owed), paid: Number(m.paid), balance: Number(m.balance), late: Number(m.late), lateSince: m.lateSince }])),
      services: inOrder(S.get(id)),
      daycare: (D.get(id) ?? []).map((d) => ({ first: d.first, hours: Number(d.hours) })),
      clubs: (C.get(id) ?? []).map((c) => ({ first: c.first, name: c.name })),
      tickets: Object.fromEntries((T.get(id) ?? []).map((t) => [t.kind, t.n])),
    }))
    .sort((a, b) => (a.name ?? a.parents[0]?.last ?? "\uffff").toLowerCase().localeCompare((b.name ?? b.parents[0]?.last ?? "\uffff").toLowerCase()) || (a.parents[0]?.first ?? "").toLowerCase().localeCompare((b.parents[0]?.first ?? "").toLowerCase()) || a.id.localeCompare(b.id));
}
