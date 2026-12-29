import { DAY_MONTH, dashed } from "@/lib/week";
import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { CueRow, DayTile, Fact, Who, WorkBar } from "@/components/cue";
import { FilterBar } from "@/components/filter-bar";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { requireStaff } from "@/lib/auth";
import { myRights, needRight } from "@/lib/rights";
import { schoolToday } from "@/lib/school-clock";
import type { Column } from "@/lib/ux-rules";
import { events, playbooks, staffNames, type EventLine } from "@/lib/work";
import { NewEvent } from "./new-event";
import { WorkTabs } from "./work-tabs";

// Work › Events (ADR 0260, SO-work-events): every event the school runs as a project, with its owner, date, progress, and the tasks that are
// late or have nobody. Upcoming / Done / All are filter tags with counts over the one table. Whoever runs events (right `events`) makes a new one.
const DAYS = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const DAY = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).replace(DAY_MONTH, dashed);
const OPEN = (e: EventLine) => e.state === "planning";

export default async function WorkEventsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await needRight("work");
  await requireStaff();
  const asked = await searchParams;
  const [all, rights, today] = await Promise.all([events(), myRights(), schoolToday()]);
  const runs = rights.includes("events");
  const [staff, books] = runs ? await Promise.all([staffNames(), playbooks()]) : [[], []];

  const show = asked.show === "done" || asked.show === "all" ? asked.show : "upcoming";
  const rows = all.filter((e) => (show === "all" ? true : show === "done" ? !OPEN(e) : OPEN(e)));
  const counts = { upcoming: all.filter(OPEN).length, done: all.filter((e) => !OPEN(e)).length };

  const cols: Column<EventLine>[] = [
    {
      key: "event",
      label: "Event",
      keep: true,
      value: (e) => e.name,
      cell: (e) => (
        <CueRow
          lead={<DayTile date={e.on_date} />}
          title={
            <Link href={`/work/events/${e.id}`} data-open-event={e.id}>
              {e.name}
            </Link>
          }
        >
          <Who id={e.owner_id} name={e.owner} />
          <span className="w-44">{e.tasks ? <WorkBar done={e.done} late={OPEN(e) ? e.late : 0} of={e.tasks} /> : <Fact icon="checklist">No tasks</Fact>}</span>
          {OPEN(e) && e.next_title ? (
            <Fact icon="next">
              {e.next_title}
              {e.next_due ? `, ${DAY(e.next_due)}` : ""}
            </Fact>
          ) : null}
        </CueRow>
      ),
    },
    {
      key: "togo",
      label: "When",
      width: "16rem",
      status: true,
      keep: true,
      value: (e) => e.on_date,
      cell: (e) => {
        if (!OPEN(e)) return <StatusChip state={e.state === "done" ? "done" : "stopped"} words={e.state === "done" ? "Done" : "Cancelled"} compact />;
        const d = DAYS(today, e.on_date);
        const n = Math.abs(d);
        return (
          <span className="inline-flex flex-wrap gap-[var(--space-1)]">
            {d === 0 ? <StatusChip state="waiting" words="Today" compact /> : <StatusChip state="blank" words={d < 0 ? `${n} ${n === 1 ? "day" : "days"} ago` : `In ${n} ${n === 1 ? "day" : "days"}`} compact />}
            {e.late ? <StatusChip state="overdue" words={`${e.late} late`} compact /> : null}
            {e.no_owner ? <StatusChip state="waiting" words={`${e.no_owner} without an owner`} compact /> : null}
          </span>
        );
      },
    },
  ];

  const action = runs ? <NewEvent playbooks={books.filter((p) => p.kind === "event").map((p) => ({ id: p.id, name: p.name, steps: p.steps, used: p.used }))} events={all.map((e) => ({ id: e.id, name: e.name, on_date: e.on_date, tasks: e.tasks }))} staff={staff} /> : undefined;

  return (
    <Screen stage="" title="Events" purpose="" action={action} tabs={<WorkTabs />}>
      <FilterBar
        action="/work"
        unboxed
        filters={[]}
        segments={{
          name: "show",
          label: "Show",
          value: show,
          options: [
            { value: "upcoming", label: "Upcoming", count: counts.upcoming },
            { value: "done", label: "Done", count: counts.done },
            { value: "all", label: "All", count: all.length },
          ],
        }}
      />
      <Section title={{ upcoming: "Upcoming", done: "Done", all: "Every event" }[show]} count={rows.length} label="Events">
        {rows.length ? (
          <DataTable label="School events" columns={cols} rows={rows} rowKey={(e) => e.id} limit={rows.length} tone={() => undefined} tableClass="b-cuelist" wide />
        ) : (
          <EmptyState>{all.length ? "No event here. Choose All to see every one." : runs ? "No events yet. New event, above, makes the first one from a playbook or last year's event." : "No events yet. Whoever runs events makes them here."}</EmptyState>
        )}
      </Section>
    </Screen>
  );
}
