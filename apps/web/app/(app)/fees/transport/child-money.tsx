import { Avatar } from "@/components/avatar";
import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { GradeChip } from "@/components/grade-chip";
import { StatusChip } from "@/components/status-chip";
import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { rs } from "../data";
import { addCharge, placeInYear, setTransport } from "./actions";
import { AddCharge, PlaceInYear, StopTransport, TransportDialog } from "./dialogs";
import { monthWords } from "./words";

type Kid = {
  id: string; name: string; grade: string | null; gradeName: string | null; placed: boolean;
  route: string | null; stop: string; fee: number | null; from: string | null;
};
const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

/** The family window's children for one fee year (ADR 0272): each child's grade that year, their transport, and the office's
 *  three actions: Transport (on a route from a month, or Stop), Add a charge (one line of the fee document), and Place in the
 *  year for a child the office's year (2026-27) does not have yet. A child shows even with no line in the year. */
export async function ChildMoney({ family, year, actor, today, from }: { family: string; year: string; actor: string; today: string; from: string }) {
  const [[plan], kids, routes, grades, campuses, benefits] = await Promise.all([
    sql<{ rules: string; month: string }[]>`
      select rules, to_char(greatest(date_trunc('month', ${today}::date + interval '1 month'), starts_on), 'YYYY-MM') as month
      from fee_plan where tenant_id = ${school()} and year_label = ${year}`,
    sql<Kid[]>`
      select c.id::text, btrim(n.first_name || ' ' || n.last_name) as name, g.code as grade, g.name as "gradeName", yp.id is not null as placed,
             r.name as route, coalesce(p.stop, '') as stop, r.monthly_fee::float8 as fee, to_char(p.from_month, 'YYYY-MM') as "from"
      from family_child fc join child c on c.id = fc.child_id and c.active
      cross join lateral pii.read_child(c.id, ${actor}) n
      left join academic_year y on y.tenant_id = c.tenant_id and y.label = ${year}
      left join year_programme yp on yp.child_id = c.id and yp.academic_year_id = y.id
      left join grade g on g.tenant_id = c.tenant_id and g.code = yp.grade_code
      left join transport_place p on p.child_id = c.id and p.to_month is null
      left join transport_route r on r.id = p.route_id
      where fc.family_id = ${family} and fc.tenant_id = ${school()}
      order by n.first_name`,
    sql<{ id: string; name: string; fee: number }[]>`
      select id::text, name, monthly_fee::float8 as fee from transport_route where tenant_id = ${school()} and active order by name`,
    sql<{ value: string; label: string }[]>`select code as value, name as label from grade where tenant_id = ${school()} order by grade_ord(tenant_id, code)`,
    sql<{ value: string; label: string }[]>`select id::text as value, name as label from campus where tenant_id = ${school()} order by name`,
    requireRight("fee_terms"),
  ]);
  if (!plan || !kids.length) return null;
  const copied = plan.rules === "copied";
  const cols: Column<Kid>[] = [
    {
      key: "child", width: "11rem", label: "Child", keep: true, value: (k) => k.name,
      cell: (k) => (
        <span className="flex items-center gap-[var(--space-2)]">
          <Avatar name={k.name} grade={k.grade ?? undefined} />
          <EntityLink kind="child" id={k.id}>{k.name}</EntityLink>
        </span>
      ),
    },
    {
      key: "grade", width: "7rem", label: year, keep: true, value: (k) => k.gradeName ?? "not placed",
      cell: (k) => (k.grade && k.gradeName ? <GradeChip grade={k.grade} label={k.gradeName} /> : <StatusChip state="toDo" words="not placed" compact />),
    },
    {
      key: "transport", width: "13rem", label: "Transport", value: (k) => k.route,
      cell: (k) => (k.route ? <span>{k.route} · <span className="num">{rs(k.fee ?? 0)}</span><span className={`${MUTED} block`}>from {monthWords(k.from ?? "")}{k.stop ? ` · ${k.stop}` : ""}</span></span> : <span className={MUTED}>none</span>),
    },
  ];
  return (
    <section aria-label="Children" className="mb-[var(--space-3)] grid gap-[var(--space-2)]">
      <DataTable
        label="Children"
        columns={cols}
        rows={kids}
        rowKey={(k) => k.id}
        actionsWidth="19rem"
        tableClass="words"
        actions={(k) => (
          <span className="flex flex-wrap justify-end gap-[var(--space-1)]">
            {!k.placed && copied ? <PlaceInYear child={k.id} name={k.name} year={year} grades={grades} campuses={campuses} today={today} from={from} action={placeInYear} /> : null}
            <AddCharge child={k.id} name={k.name} year={year} today={today} computed={!copied} benefits={benefits} from={from} action={addCharge} />
            <TransportDialog child={k.id} name={k.name} routes={routes} current={k.route ? { route: k.route, stop: k.stop } : null} month={plan.month} from={from} action={setTransport} />
            {k.route ? <StopTransport child={k.id} name={k.name} route={k.route} month={plan.month} from={from} action={setTransport} /> : null}
          </span>
        )}
      />
    </section>
  );
}
