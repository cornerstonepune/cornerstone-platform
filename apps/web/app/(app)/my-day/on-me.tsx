import Link from "@/components/link";
import { DataTable, type Folds } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { FilterBar } from "@/components/filter-bar";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { Icon, type IconName } from "@/lib/icons";
import { dateWords } from "@/lib/my-day";
import type { Column } from "@/lib/ux-rules";
import { STATE_WORDS, type EventLine, type OnMeBucket, type OnMeKind, type OnMeRow, type TaskLine, type TaskState } from "@/lib/work";
import { doneTask } from "./on-me-actions";
import { PhoneCard } from "../work/phone-card";
import { QuickAdd } from "./on-me-form";

// On me (ADR 0260, 0267): ONE list of what is on the person, from the school's records, grouped Late / Today / Tomorrow (the next school day).
// Seven kinds, each with its own drawing, each opening its own home; only a hand-made task has Done, the rest are gone when done where they
// live. The tags are in the address (`?show=onme&tag=late`), so a link says what it shows.
export type Tag = "all" | "late" | "today" | "tomorrow" | "asked";
export const TAGS: readonly Tag[] = ["all", "late", "today", "tomorrow", "asked"];

const ICON: Record<OnMeKind, IconName> = { task: "checklist", lesson: "period", cover: "educator", duty: "time", upload: "upload", notes: "note", ticket: "tickets" };
const KIND_WORDS: Record<OnMeKind, string> = { task: "Task", lesson: "Lesson", cover: "Cover", duty: "Duty", upload: "Scans to upload", notes: "Parent notes", ticket: "Parent message" };
const ORDER: Record<OnMeKind, number> = { task: 0, ticket: 1, notes: 2, upload: 3, cover: 4, lesson: 5, duty: 6 };
const HOME: Record<OnMeBucket, string> = { late: "Late", today: "Today", tomorrow: "Tomorrow", later: "Later" };
const SETS: Record<string, string> = { focus: "Home assessments", custom: "Chosen papers" };

/** One row of the list, whatever record it comes from. */
type Item = { key: string; kind: OnMeKind; ref: string; title: string; detail: string | null; bucket: OnMeBucket; urgent: boolean; at: string | null; on: string | null; n: number | null; extra: Record<string, unknown> };

const dayNo = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const hm = (t: string | null) => (t ? `${Number(t.slice(0, 2))}:${t.slice(3, 5)}` : null);
const span = (t: string | null, to: unknown) => (t ? `${hm(t)}${typeof to === "string" ? `–${hm(to)}` : ""}` : null);
const str = (v: unknown) => (typeof v === "string" ? v : null);

/** A row said in the school's words: its title and its second line. */
function worded(r: OnMeRow): Item {
  const x = r.extra ?? {};
  const base = { key: `${r.kind}:${r.ref}:${r.bucket}:${r.on_date ?? ""}`, kind: r.kind, ref: r.ref, bucket: r.bucket, urgent: r.urgent, at: r.at_time, on: r.on_date, n: r.n, extra: x };
  const eventLine = str(x.event);
  switch (r.kind) {
    case "lesson":
      return { ...base, title: r.title ?? "Lesson", detail: [r.detail, span(r.at_time, x.ends_at)].filter(Boolean).join(" · ") || null };
    case "cover":
      return { ...base, title: `Cover ${r.title ?? ""}`.trim(), detail: r.n ? `${r.n} ${r.n === 1 ? "lesson" : "lessons"} from ${hm(r.at_time)}` : "The whole day" };
    case "duty":
      return { ...base, title: r.title ?? "Duty", detail: [r.detail, span(r.at_time, x.ends_at)].filter(Boolean).join(" · ") || null };
    case "upload":
      return { ...base, title: `Scans to upload: ${r.title ?? SETS[str(x.kind) ?? ""] ?? "Assessment"}`, detail: `${r.detail ?? ""} · ${r.n} ${r.n === 1 ? "copy" : "copies"} given`.replace(/^ · /, "") };
    case "notes":
      return { ...base, title: `Sign ${r.n} parent ${r.n === 1 ? "note" : "notes"}`, detail: r.detail };
    case "ticket":
      return { ...base, title: r.title ?? "Parent message", detail: [r.detail, typeof x.level_label === "string" ? `Level ${x.level} · ${x.level_label}` : null].filter(Boolean).join(" · ") || null };
    default:
      return { ...base, title: r.title ?? "Task", detail: eventLine };
  }
}

/** The list the person reads: rows in their groups, urgent first, then by time, then by kind. */
export function items(rows: readonly OnMeRow[]): Item[] {
  return rows.map(worded).sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.on ?? "").localeCompare(b.on ?? "") || (a.at ?? "99").localeCompare(b.at ?? "99") || ORDER[a.kind] - ORDER[b.kind] || a.title.localeCompare(b.title));
}

/** The rows a tag keeps. */
export const narrow = (list: readonly Item[], tag: Tag) => (tag === "all" || tag === "asked" ? list : list.filter((i) => i.bucket === tag));

/** What the tab says it holds: what is late or on today. */
export const waitingOnMe = (rows: readonly OnMeRow[]) => rows.filter((r) => r.bucket === "late" || r.bucket === "today").length;

const TONE_STATE = { todo: { s: "blank", w: STATE_WORDS.todo }, doing: { s: "withChildren", w: STATE_WORDS.doing }, waiting: { s: "waiting", w: STATE_WORDS.waiting }, done: { s: "done", w: STATE_WORDS.done } } as const;
const lateBy = (i: Item, today: string) => (i.kind === "task" && i.on && i.on < today ? dayNo(today) - dayNo(i.on) : 0);

/** A task someone asked of another, as a row of the same list. */
const askedItem = (t: TaskLine): Item => ({ key: `asked:${t.id}`, kind: "task", ref: t.id, title: t.title, detail: t.owner ? `For ${t.owner}` : "No one yet", bucket: "later", urgent: t.urgent, at: t.due_time, on: t.due_on, n: null, extra: { state: t.state, event_id: t.event_id, event: t.event, must_send: t.must_send } });

function Home({ i }: { i: Item }) {
  const title = (
    <>
      {i.urgent ? <span className="b-tag" data-urgent="">Urgent </span> : null}
      <span className="inline-flex items-center gap-[var(--space-1)]">
        <Icon name={ICON[i.kind]} size={16} />
        <span className="sr-only">{KIND_WORDS[i.kind]}: </span>
        {i.kind === "task" ? <Link href={`/work/tasks/${i.ref}`} data-task={i.ref}>{i.title}</Link> : null}
        {i.kind === "ticket" ? <EntityLink kind="ticket" id={i.ref}>{i.title}</EntityLink> : null}
        {i.kind === "upload" ? <EntityLink kind="assessment" id={i.ref}>{i.title}</EntityLink> : null}
        {i.kind === "notes" ? <Link href={`/children/assessments/parent-notes?${new URLSearchParams({ assessment: i.ref, state: "sign" })}`}>{i.title}</Link> : null}
        {i.kind === "lesson" || i.kind === "cover" ? <Link href={`/my-day?${new URLSearchParams({ show: "lessons", day: i.on ?? "", ...(i.kind === "lesson" || i.n ? { open: `lesson:${i.ref}` } : {}) })}`} data-lesson={i.ref}>{i.title}</Link> : null}
        {i.kind === "duty" ? <Link href="/work/duties" data-duty={i.ref}>{i.title}</Link> : null}
      </span>
    </>
  );
  return title;
}

export function OnMe({ rows, asked, tag, today, me, people, events }: { rows: readonly OnMeRow[]; asked: readonly TaskLine[] | null; tag: Tag; today: string; me: string; people: readonly { id: string; name: string }[]; events: readonly EventLine[] }) {
  const all = items(rows);
  const list = tag === "asked" ? (asked ?? []).map(askedItem) : narrow(all, tag);
  const folds: Folds<Item> = (["late", "today", "tomorrow", "later"] as const)
    .map((key) => ({ key, rows: tag === "asked" ? (key === "later" ? list : []) : list.filter((i) => i.bucket === key) }))
    .filter((g) => g.rows.length)
    .map((g) => ({
      key: g.key,
      open: true,
      rows: g.rows,
      head: <h3 className="b-grp-h" data-group={g.key}>{tag === "asked" ? "Asked by me" : HOME[g.key]} <span className="b-count">{g.rows.length}</span></h3>,
    }));
  const cols: Column<Item>[] = [
    { key: "item", label: "What", keep: true, value: (i) => i.title, line: true, cell: (i) => <Home i={i} /> },
    { key: "detail", label: "Where", value: (i) => i.detail, cell: (i) => (i.kind === "task" && i.extra.event_id ? <Link href={`/work/events/${String(i.extra.event_id)}`}>{str(i.extra.event)}</Link> : i.detail) },
    {
      key: "due",
      label: "When",
      keep: true,
      width: "9rem",
      value: (i) => (lateBy(i, today) ? `late ${lateBy(i, today)} ${lateBy(i, today) === 1 ? "day" : "days"}` : i.kind === "task" ? (i.on ? (i.on === today ? "Today" : dateWords(i.on)) : null) : (hm(i.at) ?? (i.bucket === "tomorrow" && i.on ? dateWords(i.on) : null))),
      tone: (i) => (lateBy(i, today) || i.bucket === "late" ? "act" : null),
    },
    { key: "state", label: "State", status: true, width: "8rem", value: (i) => (i.kind === "task" ? str(i.extra.state) : null), cell: (i) => (i.kind === "task" && str(i.extra.state) ? <StatusChip state={TONE_STATE[i.extra.state as TaskState].s} words={TONE_STATE[i.extra.state as TaskState].w} /> : null) },
    {
      key: "done",
      label: "",
      keep: true,
      width: "6rem",
      value: () => null,
      cell: (i) =>
        i.kind !== "task" || tag === "asked" ? null : Number(i.extra.must_send) ? (
          <Link href={`/work/tasks/${i.ref}`}>Open to send</Link>
        ) : (
          <form action={doneTask}>
            <input type="hidden" name="task" value={i.ref} />
            <Button variant="outline" size="sm" data-done={i.ref}>Done</Button>
          </form>
        ),
    },
  ];
  const count = (t: Tag) => (t === "asked" ? (asked ? asked.length : undefined) : narrow(all, t).length);
  const label = (t: Tag) => ({ all: "All", late: "Late", today: "Today", tomorrow: "Tomorrow", asked: "Asked by me" })[t];
  return (
    <div data-on-me="" data-tag={tag}>
      <PhoneCard />
      <Section title="My jobs" count={all.length} why="Everything waiting on you from the school's records: tasks, lessons, cover, duties, scans, parent notes and parents. Each opens where it lives." label="My jobs">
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
            all: { value: "all", label: label("all"), count: all.length },
            options: TAGS.filter((t) => t !== "all").map((t) => ({ value: t, label: label(t), count: count(t), state: t === "late" ? ("act" as const) : undefined })),
          }}
        />
        {list.length ? (
          <DataTable label="On me" columns={cols} rows={list} rowKey={(i) => i.key} folds={folds} more={{ page: 1, href: () => "/my-day?show=onme" }} limit={Math.max(1, list.length)} tone={() => undefined} wide />
        ) : (
          <EmptyState>{tag === "asked" ? "Nothing you asked of others is waiting." : tag === "all" ? "Nothing is waiting on you." : "Nothing here."}</EmptyState>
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
