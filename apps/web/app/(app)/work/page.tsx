import Link from "@/components/link";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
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
const DAY = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).replace("Sept", "Sep");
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
        <span className="grid gap-[var(--space-1)]">
          <Link href={`/work/events/${e.id}`} className="font-semibold" data-open-event={e.id}>
            {e.name}
          </Link>
          {OPEN(e) && e.next_title ? (
            <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">
              Next: {e.next_title}
              {e.next_due ? ` · ${DAY(e.next_due)}` : ""}
            </span>
          ) : null}
        </span>
      ),
    },
    { key: "date", label: "Date", width: "6rem", value: (e) => e.on_date, cell: (e) => <span className="whitespace-nowrap">{DAY(e.on_date)}</span> },
    {
      key: "togo",
      label: "To go",
      width: "6rem",
      num: true,
      value: (e) => (OPEN(e) ? DAYS(today, e.on_date) : null),
      cell: (e) => {
        if (!OPEN(e)) return <StatusChip state={e.state === "done" ? "done" : "stopped"} words={e.state === "done" ? "Done" : "Cancelled"} />;
        const d = DAYS(today, e.on_date);
        return <span className="whitespace-nowrap">{d === 0 ? "today" : d < 0 ? `${-d} ${d === -1 ? "day" : "days"} ago` : `${d} ${d === 1 ? "day" : "days"}`}</span>;
      },
    },
    { key: "owner", label: "Owner", width: "10rem", keep: true, value: (e) => e.owner, cell: (e) => <EntityLink kind="staff" id={e.owner_id}>{e.owner ?? ""}</EntityLink> },
    {
      key: "progress",
      label: "Progress",
      width: "9rem",
      num: true,
      keep: true,
      value: (e) => (e.tasks ? Math.round((e.done / e.tasks) * 100) : null),
      cell: (e) => <span className="whitespace-nowrap">{e.tasks ? `${e.done} of ${e.tasks} · ${Math.round((e.done / e.tasks) * 100)}%` : "No tasks"}</span>,
    },
    { key: "late", label: "Late", width: "5rem", num: true, value: (e) => (OPEN(e) ? e.late : 0), tone: (e) => (OPEN(e) && e.late ? "act" : null) },
    { key: "noowner", label: "No owner", width: "6rem", num: true, value: (e) => (OPEN(e) ? e.no_owner : 0), tone: (e) => (OPEN(e) && e.no_owner ? "wait" : null) },
  ];

  const action = runs ? <NewEvent playbooks={books.filter((p) => p.kind === "event").map((p) => ({ id: p.id, name: p.name, steps: p.steps, used: p.used }))} events={all.map((e) => ({ id: e.id, name: e.name, on_date: e.on_date, tasks: e.tasks }))} staff={staff} /> : undefined;

  return (
    <Screen stage="Work" title="Events" purpose="Every school event with its owner and tasks. Late and unassigned tasks are counted so you see which event needs you." action={action}>
      <WorkTabs />
      <FilterBar
        action="/work"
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
      <Section title="Events" count={rows.length} label="Events">
        {rows.length ? (
          <DataTable label="School events" columns={cols} rows={rows} rowKey={(e) => e.id} limit={rows.length} tone={() => undefined} wide />
        ) : (
          <EmptyState action={action}>{all.length ? "No event here. Choose All to see every one." : runs ? "No events yet. Make the first one from a playbook or last year's event." : "No events yet. Whoever runs events makes them here."}</EmptyState>
        )}
      </Section>
    </Screen>
  );
}
