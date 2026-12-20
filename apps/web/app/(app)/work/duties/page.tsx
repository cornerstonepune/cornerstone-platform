import { Screen } from "@/components/app-frame";
import { DataTable, type Folds } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { Section } from "@/components/section";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { needRight, requireRight } from "@/lib/rights";
import type { Column } from "@/lib/ux-rules";
import { duties, staffNames, type DutyLine } from "@/lib/work";
import { endDuty } from "./actions";
import { DutyDialog } from "./duty-dialog";
import { WorkTabs } from "../work-tabs";

// Work › Duties (SO-work-duties, ADR 0267): the duty rota: assembly, gate, bus, by the day of the week. Everyone with Work reads it; whoever
// runs events (right `events`) adds, changes and ends a duty. A duty appears on its person's On me on its days, so nobody types it each day.
const WEEK = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const SHORT = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const at = (t: string | null) => (t ? `${Number(t.slice(0, 2))}:${t.slice(3, 5)}` : "");

export default async function DutiesPage() {
  await requireStaff();
  await needRight("work");
  const [rows, may, staff] = await Promise.all([duties(), requireRight("events"), staffNames()]);
  const first = (d: DutyLine) => d.weekdays[0] ?? 7;
  const folds: Folds<DutyLine> = [1, 2, 3, 4, 5, 6, 7]
    .map((n) => ({ n, rows: rows.filter((d) => first(d) === n) }))
    .filter((g) => g.rows.length)
    .map((g) => ({ key: String(g.n), open: true, rows: g.rows, head: <h3 className="b-grp-h" data-weekday={g.n}>{WEEK[g.n]} <span className="b-count">{g.rows.length}</span></h3> }));
  const cols: Column<DutyLine>[] = [
    { key: "title", label: "Duty", keep: true, value: (d) => d.title, cell: (d) => <span className="font-semibold" data-duty={d.id}>{d.title}</span> },
    { key: "place", label: "Where", width: "10rem", value: (d) => d.place },
    { key: "days", label: "Days", width: "11rem", keep: true, value: (d) => d.weekdays.map((n) => SHORT[n]).join(" ") },
    { key: "time", label: "Time", width: "8rem", keep: true, value: (d) => `${at(d.starts_at)}${d.ends_at ? `–${at(d.ends_at)}` : ""}`, cell: (d) => <span className="whitespace-nowrap">{at(d.starts_at)}{d.ends_at ? `–${at(d.ends_at)}` : ""}</span> },
    { key: "who", label: "Who", width: "12rem", keep: true, value: (d) => d.person, cell: (d) => <EntityLink kind="staff" id={d.staff_id}>{d.person}</EntityLink> },
    ...(may
      ? [
          {
            key: "act",
            label: "",
            keep: true,
            width: "10rem",
            value: () => null,
            cell: (d: DutyLine) => (
              <span className="inline-flex flex-wrap gap-[var(--space-1)]">
                <DutyDialog staff={staff} duty={d} />
                {d.valid_to ? (
                  <span className="whitespace-nowrap" data-duty-ended={d.id}>Ends today</span>
                ) : (
                  <form action={endDuty}>
                    <input type="hidden" name="duty" value={d.id} />
                    <Button variant="outline" size="sm" data-duty-end={d.id}>End</Button>
                  </form>
                )}
              </span>
            ),
          } satisfies Column<DutyLine>,
        ]
      : []),
  ];
  return (
    <Screen stage="Work" title="Duties" purpose="Who has which duty on which day. A duty shows on its person's On me on its days." action={may ? <DutyDialog staff={staff} primary /> : undefined} next={null}>
      <WorkTabs />
      <Section title="Duty rota" count={rows.length} label="Duty rota">
        {rows.length ? (
          <DataTable label="Duties" columns={cols} rows={rows} rowKey={(d) => d.id} folds={folds} more={{ page: 1, href: () => "/work/duties" }} limit={Math.max(1, rows.length)} tone={() => undefined} wide />
        ) : (
          <EmptyState>{may ? "No duty yet. Add assembly, the gate or the bus." : "No duty is on the rota yet."}</EmptyState>
        )}
      </Section>
    </Screen>
  );
}
