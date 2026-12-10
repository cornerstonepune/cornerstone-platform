import { ViewToggle, type Lane } from "@/components/kanban-board";
import { LaneTable } from "@/components/lane-table";
import { Section } from "@/components/section";
import type { Tone } from "@/components/status-chip";
import { Tip } from "@/components/tip";
import { PERIODS, type Period } from "@/lib/my-day";
import type { WorkFilters } from "@/lib/today-waiting";
import { todayAt, WorkFilterBar } from "./waiting-work";

// My day, part two (CP-69; ADR 0213): what waits on the person as one grid, grouped by urgency (Do now, This week, When ready) and Done. The
// time filter narrows Done only, because work that waits is as of now. Its words say so once, quietly.
type Q = Record<string, string | undefined>;
// Every stage shows its first two rows; a tag above the grid (with its count) or a stage's "Show all" row opens that one stage, its
// first ten, and its own "Show all" row the whole of it (P6: a phone's page stays under four screens until the person asks for more).
const CAP = 2;
const ONE_CAP = 10;
const TONE: Record<string, Tone> = { now: "act", week: "wait", ready: "quiet", done: "ok" };

export function MyBoard({ lanes, q, day, period, f, classes, subjects }: { lanes: readonly Lane[]; q: Q; day: string; period: Period; f: WorkFilters; classes: readonly string[]; subjects: readonly { code: string; label: string }[] }) {
  const waiting = lanes.filter((l) => l.key !== "done").reduce((n, l) => n + l.count, 0);
  const one = lanes.find((l) => l.key === q.lane);
  return (
    <div data-my-tasks="" data-day={day}>
    <Section
      title="Waiting on you"
      count={waiting}
      why={
        <>
          Most urgent first. A row opens its work on the right; the button does the next step.{" "}
          <Tip term="sign off, home assessment, class paper">
            Sign off: you confirm a paper&rsquo;s marked answers, and only then do its results count. A home assessment is each child&rsquo;s own paper for the week; a class paper is one paper the whole class sits. Neither prints until you approve it.
          </Tip>
        </>
      }
      aside={
        <span className="inline-flex flex-wrap items-center gap-[var(--space-2)]" data-time-filter>
          <span className="b-muted" data-time-note>Done in</span>
          <ViewToggle current={period} views={PERIODS.map((p) => ({ key: p.key, label: p.label, icon: "period" as const, href: todayAt(q, { period: p.key }) }))} />
        </span>
      }
      label="My tasks"
    >
      <WorkFilterBar q={q} f={f} classes={classes} subjects={subjects} lanes={{ name: "lane", label: "When", value: one?.key, all: { value: "", label: "All", count: lanes.reduce((n, l) => n + l.count, 0) }, options: lanes.map((l) => ({ value: l.key, label: l.label, count: l.count, state: TONE[l.key] })) }} />
      <LaneTable label="Waiting on you" lanes={one ? [one] : lanes} quietChips wide cap={q.all ? undefined : one ? ONE_CAP : CAP} more={(lane) => todayAt(q, one ? { lane, all: "1" } : { lane })} />
    </Section>
    </div>
  );
}
