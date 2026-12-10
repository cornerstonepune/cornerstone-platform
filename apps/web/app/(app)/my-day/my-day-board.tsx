import { ViewToggle, type Lane } from "@/components/kanban-board";
import { LaneTable } from "@/components/lane-table";
import { Section } from "@/components/section";
import { PERIODS, type Period } from "@/lib/my-day";
import type { WorkFilters } from "@/lib/today-waiting";
import { todayAt, WorkFilterBar } from "./waiting-work";

// My day, part two (CP-69; ADR 0213): what waits on the person as one grid, grouped by urgency (Do now, This week, When ready) and Done. The
// time filter narrows Done only, because work that waits is as of now. Its words say so once, quietly.
type Q = Record<string, string | undefined>;

export function MyBoard({ lanes, q, day, period, f, classes, subjects }: { lanes: readonly Lane[]; q: Q; day: string; period: Period; f: WorkFilters; classes: readonly string[]; subjects: readonly { code: string; label: string }[] }) {
  const waiting = lanes.filter((l) => l.key !== "done").reduce((n, l) => n + l.count, 0);
  return (
    <div data-my-tasks="" data-day={day}>
    <Section
      title="Waiting on you"
      count={waiting}
      why="Most urgent first. A row opens its work on the right; the button does the next step."
      aside={
        <span className="inline-flex flex-wrap items-center gap-[var(--space-2)]" data-time-filter>
          <span className="b-muted" data-time-note>Done in</span>
          <ViewToggle current={period} views={PERIODS.map((p) => ({ key: p.key, label: p.label, icon: "period" as const, href: todayAt(q, { period: p.key }) }))} />
        </span>
      }
      label="My tasks"
    >
      <WorkFilterBar q={q} f={f} classes={classes} subjects={subjects} />
      <LaneTable label="Waiting on you" lanes={lanes} quietChips />
    </Section>
    </div>
  );
}
