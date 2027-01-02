import { Avatar } from "@/components/avatar";
import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { GradeChip } from "@/components/grade-chip";
import { StatusChip } from "@/components/status-chip";
import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";
import { requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { addCharge, placeInYear } from "./actions";
import { AddCharge, PlaceInYear } from "./dialogs";

type Kid = { id: string; name: string; grade: string | null; gradeName: string | null; placed: boolean };

/** The family window's children for one fee year (ADR 0272): each child's grade that year, and the office's two actions: Add a charge (one line of the fee
 *  document), and Place in the year for a child the office's year (2026-27) does not have yet. A child shows even with no line in the year. The bus is with
 *  the child's daycare and clubs (ADR 0338). */
export async function ChildMoney({ family, year, actor, today, from }: { family: string; year: string; actor: string; today: string; from: string }) {
  const [[plan], kids, grades, campuses, benefits] = await Promise.all([
    sql<{ rules: string }[]>`
      select rules from fee_plan where tenant_id = ${school()} and year_label = ${year}`,
    sql<Kid[]>`
      select c.id::text, btrim(n.first_name || ' ' || n.last_name) as name, g.code as grade, g.name as "gradeName", yp.id is not null as placed
      from family_child fc join child c on c.id = fc.child_id and c.active
      cross join lateral pii.read_child(c.id, ${actor}) n
      left join academic_year y on y.tenant_id = c.tenant_id and y.label = ${year}
      left join year_programme yp on yp.child_id = c.id and yp.academic_year_id = y.id
      left join grade g on g.tenant_id = c.tenant_id and g.code = yp.grade_code
      where fc.family_id = ${family} and fc.tenant_id = ${school()}
      order by n.first_name`,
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
          </span>
        )}
      />
    </section>
  );
}
