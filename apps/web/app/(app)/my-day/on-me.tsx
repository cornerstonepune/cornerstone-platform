import Link from "@/components/link";
import { DataTable, type Folds } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { dateWords } from "@/lib/my-day";
import type { Column } from "@/lib/ux-rules";
import { STATE_WORDS, type EventLine, type TaskLine } from "@/lib/work";
import { PhoneCard } from "../work/phone-card";
import { QuickAdd } from "./on-me-form";

// On me (ADR 0260): what is pending on the person across classes and events, as filter tags with counts over ONE table, grouped Do first
// (urgent or late), Today, Later. Done tasks never show. The tags are in the address (`?show=onme&tag=late`), so a link says what it shows.
export type Tag = "all" | "late" | "today" | "week" | "asked";
export const TAGS: readonly Tag[] = ["all", "late", "today", "week", "asked"];

const dayNo = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const lateBy = (t: TaskLine, today: string) => (t.due_on && t.due_on < today ? dayNo(today) - dayNo(t.due_on) : 0);
const open = (ts: readonly TaskLine[]) => ts.filter((t) => t.state !== "done");

/** The open tasks a tag keeps (asked: the caller passes what the person asked of others). */
export function narrow(ts: readonly TaskLine[], tag: Tag, today: string): TaskLine[] {
  const o = open(ts);
  if (tag === "late") return o.filter((t) => lateBy(t, today) > 0);
  if (tag === "today") return o.filter((t) => t.due_on === today);
  if (tag === "week") return o.filter((t) => t.due_on && t.due_on <= new Date(Date.parse(`${today}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10));
  return o;
}

/** What the tab says it holds: open tasks late or due today. */
export const waitingOnMe = (mine: readonly TaskLine[], today: string) => open(mine).filter((t) => t.due_on != null && t.due_on <= today).length;

const TONE_STATE = { todo: { s: "blank", w: STATE_WORDS.todo }, doing: { s: "withChildren", w: STATE_WORDS.doing }, waiting: { s: "waiting", w: STATE_WORDS.waiting }, done: { s: "done", w: STATE_WORDS.done } } as const;

export function OnMe({ mine, asked, tag, today, me, people, events }: { mine: readonly TaskLine[]; asked: readonly TaskLine[] | null; tag: Tag; today: string; me: string; people: readonly { id: string; name: string }[]; events: readonly EventLine[] }) {
  const rows = narrow(tag === "asked" ? (asked ?? []) : mine, tag, today);
  const group = (t: TaskLine) => (t.urgent || lateBy(t, today) > 0 ? "first" : t.due_on === today ? "today" : "later");
  const folds: Folds<TaskLine> = (
    [
      ["first", "Do first: urgent or late"],
      ["today", "Today"],
      ["later", "Later"],
    ] as const
  )
    .map(([key, words]) => ({ key, words, rows: rows.filter((t) => group(t) === key) }))
    .filter((g) => g.rows.length)
    .map((g) => ({ key: g.key, open: true, rows: g.rows, head: <h3 className="b-grp-h" data-group={g.key}>{g.words} <span className="b-count">{g.rows.length}</span></h3> }));
  const cols: Column<TaskLine>[] = [
    {
      key: "task",
      label: "Task",
      value: (t) => t.title,
      line: true,
      cell: (t) => (
        <>
          {t.urgent ? <span className="b-tag" data-urgent="">Urgent </span> : null}
          <Link href={`/work/tasks/${t.id}`} data-task={t.id}>{t.title}</Link>
        </>
      ),
    },
    ...(tag === "asked" ? [{ key: "owner", label: "For", value: (t: TaskLine) => t.owner ?? "No one yet" } satisfies Column<TaskLine>] : []),
    { key: "event", label: "Event", value: (t) => t.event, cell: (t) => (t.event_id ? <Link href={`/work/events/${t.event_id}`}>{t.event}</Link> : null) },
    {
      key: "due",
      label: "Due",
      width: "9rem",
      value: (t) => (t.due_on ? (lateBy(t, today) ? `late ${lateBy(t, today)} ${lateBy(t, today) === 1 ? "day" : "days"}` : t.due_on === today ? "Today" : dateWords(t.due_on)) : null),
      tone: (t) => (lateBy(t, today) ? "act" : null),
    },
    { key: "state", label: "State", status: true, width: "8rem", value: (t) => t.state, cell: (t) => <StatusChip state={TONE_STATE[t.state].s} words={TONE_STATE[t.state].w} /> },
    { key: "must", label: "Must send", num: true, width: "6rem", value: (t) => (t.must_send ? t.must_send : null) },
  ];
  const count = (t: Tag) => narrow(t === "asked" ? (asked ?? []) : mine, t, today).length;
  const label = (t: Tag) => ({ all: "All", late: "Late", today: "Today", week: "This week", asked: "Asked by me" })[t];
  return (
    <div data-on-me="" data-tag={tag}>
      <PhoneCard />
      <Section title="My jobs" count={narrow(mine, "all", today).length} why="Jobs waiting on you, from every class and event. A job opens on its own page." label="My jobs">
        <QuickAdd people={people} me={me} />
        <FilterBar
          action="/my-day"
          wrap
          keep={{ show: "onme" }}
          filters={[]}
          segments={{
            name: "tag",
            label: "Show",
            value: tag,
            all: { value: "all", label: label("all"), count: narrow(mine, "all", today).length },
            options: TAGS.filter((t) => t !== "all").map((t) => ({ value: t, label: label(t), count: t === "asked" ? (asked ? count("asked") : undefined) : count(t), state: t === "late" ? ("act" as const) : undefined })),
          }}
        />
        {rows.length ? (
          <DataTable label="Tasks on me" columns={cols} rows={rows} rowKey={(t) => t.id} folds={folds} more={{ page: 1, href: () => "/my-day?show=onme" }} limit={Math.max(1, rows.length)} tone={() => undefined} wide />
        ) : (
          <EmptyState>{tag === "asked" ? "Nothing you asked of others is waiting." : tag === "all" ? "Nothing is waiting on you. Add a task above." : "Nothing here."}</EmptyState>
        )}
      </Section>
      {events.length ? (
        <Section title="My events" count={events.length} why="Events you own: tasks done and late." label="My events">
          <ul className="flex flex-wrap gap-[var(--space-3)]" data-my-events="">
            {events.map((e) => (
              <li key={e.id}>
                <Link href={`/work/events/${e.id}`}>{e.name}</Link> <span className="b-muted">{e.done} of {e.tasks} done{e.late ? `, ${e.late} late` : ""}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}
