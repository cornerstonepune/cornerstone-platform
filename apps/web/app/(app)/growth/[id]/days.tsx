import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import { StatusChip } from "@/components/status-chip";
import { sql } from "@/lib/db";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";

// A child's school days on their page (Attendance tab, and the overview's last ten): one row a day, newest first, read from the
// school's attendance rows for their class programme (ADR 0190: a daycare row is not a class day). A day with no row is not shown:
// not marked is never "away".
export type Day = { on: string; status: string; program: string };

export async function attendanceOf(childId: string): Promise<Day[]> {
  return sql<Day[]>`
    select on_date::text as on, status, program from attendance
    where tenant_id = (select c.tenant_id from child c where c.id = ${childId}::uuid)
      and child_id = ${childId}::uuid and program not ilike 'daycare%'
    order by on_date desc limit 40`;
}

const WORDS: Record<string, string> = { present: "Here", absent: "Away", leave: "Away, parent told us", late: "Late" };

export function ChildDays({ days, short, href }: { days: readonly Day[]; short?: boolean; href?: string }) {
  const columns: Column<Day>[] = [
    { key: "on", label: "Day", keep: true, width: "10rem", value: (d) => dateWords(d.on) },
    {
      key: "status",
      label: "Mark",
      keep: true,
      status: true,
      width: "13rem",
      value: (d) => WORDS[d.status] ?? d.status,
      cell: (d) => <StatusChip state={d.status === "present" ? "done" : "absent"} words={WORDS[d.status] ?? d.status} compact />,
    },
    ...(short ? [] : [{ key: "program", label: "Programme", width: "10rem", value: (d: Day) => d.program } satisfies Column<Day>]),
  ];
  return (
    <section aria-label="Attendance" className="grid content-start gap-2">
      <h2 className="flex items-baseline gap-2 text-[length:var(--text-title-section)]">
        {short ? "Last school days" : "School days, newest first"}
        {href ? (
          <Link href={href} className="ml-auto inline-flex min-h-6 items-center text-[length:var(--text-secondary)] font-normal">
            All days
          </Link>
        ) : null}
      </h2>
      {days.length === 0 ? (
        <p className="b-muted">No day marked yet.</p>
      ) : (
        <DataTable<Day> label="School days" columns={columns} rows={days} rowKey={(d) => `${d.on}|${d.program}`} more={{ page: 1, href: () => "" }} limit={days.length} />
      )}
    </section>
  );
}
