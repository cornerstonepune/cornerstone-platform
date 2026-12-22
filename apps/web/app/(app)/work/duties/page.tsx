import { Screen } from "@/components/app-frame";
import { DataTable, type Folds } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { CueRow, Fact, WeekDots, Who, type CueName } from "@/components/cue";
import { Section } from "@/components/section";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth";
import { needRight, requireRight } from "@/lib/rights";
import { schoolToday } from "@/lib/school-clock";
import type { Column } from "@/lib/ux-rules";
import { duties, staffNames, type DutyLine } from "@/lib/work";
import { endDuty } from "./actions";
import { DutyDialog } from "./duty-dialog";
import { WorkTabs } from "../work-tabs";

// Work › Duties (SO-work-duties, ADR 0267): the duty rota: assembly, gate, bus, by the day of the week. Everyone with Work reads it; whoever
// runs events (right `events`) adds, changes and ends a duty. A duty appears on its person's On me on its days, so nobody types it each day.
/** The drawing a duty wears: the bus, the lunch hall and the gate have their own, any other wears the badge. */
const dutyCue = (title: string): CueName => (/\bbus\b/i.test(title) ? "transport" : /lunch|snack|tiffin|dining/i.test(title) ? "food" : /gate|pick ?up|arrival/i.test(title) ? "pickup" : "duty");
const at = (t: string | null) => (t ? `${Number(t.slice(0, 2))}:${t.slice(3, 5)}` : "");

export default async function DutiesPage() {
  await requireStaff();
  await needRight("work");
  const [rows, may, staff] = await Promise.all([duties(), requireRight("events"), staffNames()]);
  const today = await schoolToday();
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
  const on = (d: DutyLine) => d.weekdays.includes(weekday);
  const folds: Folds<DutyLine> = [
    { key: "today", words: "Today", rows: rows.filter(on) },
    { key: "other", words: "Other days", rows: rows.filter((d) => !on(d)) },
  ]
    .filter((g) => g.rows.length)
    .map((g) => ({ key: g.key, open: true, rows: [...g.rows].sort((a, b) => a.starts_at.localeCompare(b.starts_at)), head: <h3 className="b-grp-h">{g.words} <span className="b-count">{g.rows.length}</span></h3> }));
  const cols: Column<DutyLine>[] = [
    {
      key: "title",
      label: "Duty",
      keep: true,
      value: (d) => d.title,
      cell: (d) => (
        <CueRow cue={dutyCue(d.title)} title={<span data-duty={d.id}>{d.title}</span>}>
          <WeekDots days={d.weekdays} today={weekday} />
          <Fact icon="time">{at(d.starts_at)}{d.ends_at ? `–${at(d.ends_at)}` : ""}</Fact>
          {d.place ? <Fact icon="place">{d.place}</Fact> : null}
          <Who id={d.staff_id} name={d.person} />
        </CueRow>
      ),
    },
  ];
  const acts = (d: DutyLine) => (
    <span className="inline-flex flex-wrap items-center gap-[var(--space-1)]">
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
  );
  return (
    <Screen stage="Work" title="Duties" purpose="" action={may ? <DutyDialog staff={staff} primary /> : undefined} next={null}>
      <WorkTabs />
      <Section title="Duty rota" count={rows.length} label="Duty rota">
        {rows.length ? (
          <DataTable label="Duties" columns={cols} rows={rows} rowKey={(d) => d.id} folds={folds} more={{ page: 1, href: () => "/work/duties" }} limit={Math.max(1, rows.length)} tone={() => undefined} tableClass="b-cuelist" actions={may ? acts : undefined} actionsWidth="13rem" wide />
        ) : (
          <EmptyState>{may ? "No duty yet. Add assembly, the gate or the bus." : "No duty is on the rota yet."}</EmptyState>
        )}
      </Section>
    </Screen>
  );
}
