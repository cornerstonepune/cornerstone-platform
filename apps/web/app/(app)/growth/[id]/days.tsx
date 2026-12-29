import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import { StatusChip } from "@/components/status-chip";
import { sql } from "@/lib/db";
import { figure } from "@/lib/figures";
import { today } from "@/lib/queries-coordinator";
import type { Column } from "@/lib/ux-rules";
import { dateWords } from "@/lib/week";

// A child's school days on their page (Attendance tab, and the overview's last ten): one row a day, newest first, read from
// `child_day` (ADR 0330: the register's mark, else the attendance report's class row; a daycare row is not a school day). A day with no row is not shown:
// not marked is never "away".
export type Day = { on: string; status: string; program: string | null };

export async function attendanceOf(childId: string): Promise<Day[]> {
  return sql<Day[]>`
    select on_date::text as on, case when late then 'late' else mark end as status, program from child_day
    where child_id = ${childId}::uuid order by on_date desc limit 40`;
}

/** A child's attendance this school year so far, the one figure every page says (`child_attendance`, ADR 0330). Null with no day marked. */
export type YearAttendance = { pct: number; present: number; marked: number; since: string };
export async function attendanceThisYear(childId: string): Promise<YearAttendance | null> {
  const [r] = await sql<YearAttendance[]>`
    select pct::float8 as pct, present, present + absent + leave as marked, starts_on::text as since from child_attendance
    where child_id = ${childId}::uuid and ${today()} between starts_on and ends_on limit 1`;
  return r ?? null;
}

const WORDS: Record<string, string> = { present: "Here", absent: "Away", leave: "Away, parent told us", late: "Late" };

export function ChildDays({ days, short, href, year, childId }: { childId?: string; days: readonly Day[]; short?: boolean; href?: string; year?: YearAttendance | null }) {
  const columns: Column<Day>[] = [
    { key: "on", label: "Day", keep: true, width: "10rem", value: (d) => dateWords(d.on) },
    {
      key: "status",
      label: "Mark",
      keep: true,
      status: true,
      width: "13rem",
      value: (d) => WORDS[d.status] ?? d.status,
      cell: (d) => <StatusChip state={d.status === "present" ? "done" : d.status === "late" ? "late" : "absent"} words={WORDS[d.status] ?? d.status} compact />,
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
      {year ? <p data-attendance-year="" {...(childId ? figure("attendance.child-year", year.pct.toFixed(1), childId) : {})}>{`Here ${year.present} of ${year.marked} days marked this school year, ${year.pct.toFixed(1)}%.`}</p> : null}
      {days.length === 0 ? (
        <p className="b-muted">No day marked yet.</p>
      ) : (
        <DataTable<Day> label="School days" columns={columns} rows={days} rowKey={(d) => `${d.on}|${d.program}`} more={{ page: 1, href: () => "" }} limit={days.length} />
      )}
    </section>
  );
}
