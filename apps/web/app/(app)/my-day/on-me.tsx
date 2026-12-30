import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { FilterBar } from "@/components/filter-bar";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { ActionButton, ActionLink } from "@/components/ui/action";
import { CueRow, DayTile, Fact, CUES, CueTile, WorkBar, ticketCue, type CueName } from "@/components/cue";
import { GradeChip } from "@/components/grade-chip";
import { Icon, type IconName } from "@/lib/icons";
import { dueWords, type Ticket } from "@/lib/tickets";
import type { Look } from "@/lib/subject-looks";
import { dateWords } from "@/lib/my-day";
import type { Column } from "@/lib/ux-rules";
import { STATE_WORDS, type EventLine, type OnMeBucket, type OnMeKind, type OnMeRow, type TaskLine } from "@/lib/work";
import { doneTask } from "./on-me-actions";
import { PhoneCard } from "../work/phone-card";
import { AddJob } from "./on-me-form";

// On me (ADR 0260, 0267): ONE list of what is on the person, from the school's records, grouped Late / Today / Tomorrow (the next school day).
// Seven kinds, each with its own drawing, each opening its own home; only a hand-made task has Done, the rest are gone when done where they
// live. The tags are in the address (`?show=onme&tag=late`), so a link says what it shows.
export type Tag = "all" | "late" | "today" | "tomorrow" | "later" | "asked";
export const TAGS: readonly Tag[] = ["all", "late", "today", "tomorrow", "later", "asked"];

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
      return { ...base, title: r.title ?? SETS[str(x.kind) ?? ""] ?? "Assessment", detail: r.detail };
    case "notes":
      return { ...base, title: `Sign ${r.n} parent ${r.n === 1 ? "note" : "notes"}`, detail: r.detail };
    case "ticket":
      return { ...base, title: r.title ?? "Parent message", detail: r.detail };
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

/** What a list is narrowed to by kind (`?type=`): the four things that wait on a member of staff, each the colour and drawing its rows wear. */
export const TYPES = ["parents", "tasks", "papers", "duties"] as const;
export type Type = (typeof TYPES)[number];
const TYPE_OF: Record<OnMeKind, Type | null> = { ticket: "parents", task: "tasks", upload: "papers", notes: "papers", cover: "duties", duty: "duties", lesson: null };
const TYPE_LOOK: Record<Type, { cue: CueName; words: string; one: string }> = { parents: { cue: "ticket", words: "Parents", one: "Parent" }, tasks: { cue: "task", words: "Tasks", one: "Task" }, papers: { cue: "upload", words: "Papers", one: "Paper" }, duties: { cue: "duty", words: "Duties", one: "Duty" } };

const cueOf = (i: Item, types: ReadonlyMap<string, Ticket>): CueName =>
  i.kind === "ticket" ? ticketCue(types.get(i.ref)?.type_code) : i.kind === "task" ? (i.extra.event_id ? "eventTask" : "task") : i.kind;

/** Where a row opens: its own home. */
function Name({ i }: { i: Item }) {
  if (i.kind === "ticket") return <EntityLink kind="ticket" id={i.ref}>{i.title}</EntityLink>;
  if (i.kind === "upload") return <EntityLink kind="assessment" id={i.ref}>{i.title}</EntityLink>;
  if (i.kind === "notes") return <Link href={notesHref(i)}>{i.title}</Link>;
  if (i.kind === "duty") return <Link href="/work/duties" data-duty={i.ref}>{i.title}</Link>;
  if (i.kind === "task") return <Link href={`/work/tasks/${i.ref}`} data-task={i.ref}>{i.title}</Link>;
  return <Link href={lessonHref(i)} data-lesson={i.ref}>{i.title}</Link>;
}
const notesHref = (i: Item) => `/children/assessments/parent-notes?${new URLSearchParams({ assessment: i.ref, state: "sign" })}`;
const lessonHref = (i: Item) => `/my-day?${new URLSearchParams({ show: "lessons", day: i.on ?? "", ...(i.kind === "lesson" || i.n ? { open: `lesson:${i.ref}` } : {}) })}`;

/** The one thing to do with a row, said by its button. */
function Act({ i, asked }: { i: Item; asked: boolean }) {
  if (asked) return null;
  if (i.kind === "ticket") return <ActionLink kind="send" small icon="tickets" href={`/children/parents?t=${i.ref}`}>Reply</ActionLink>;
  if (i.kind === "upload") return <ActionLink kind="upload" small href={`/children/assessments/${i.ref}`}>Upload</ActionLink>;
  if (i.kind === "notes") return <ActionLink kind="sign" small href={notesHref(i)}>Sign</ActionLink>;
  if (i.kind !== "task") return null;
  if (Number(i.extra.must_send)) return <ActionLink kind="send" small href={`/work/tasks/${i.ref}`}>Send</ActionLink>;
  return (
    <form action={doneTask}>
      <input type="hidden" name="task" value={i.ref} />
      <ActionButton kind="sign" icon="confirm" small data-done={i.ref}>Done</ActionButton>
    </form>
  );
}

/** When it is due, as a chip: red once its time has passed, amber today, quiet after. */
function When({ i, today, now, types }: { i: Item; today: string; now: number; types: ReadonlyMap<string, Ticket> }) {
  if (i.kind === "ticket") {
    const t = types.get(i.ref);
    const d = t ? dueWords(t, now) : null;
    if (!d) return i.bucket === "late" ? <StatusChip state="overdue" words="Late" compact /> : null;
    return <StatusChip state={d.late ? "overdue" : "waiting"} words={d.late ? `${d.words.replace("late ", "")} late` : d.words} compact />;
  }
  const days = lateBy(i, today);
  if (days || i.bucket === "late") return <StatusChip state="overdue" words={days ? `${days} ${days === 1 ? "day" : "days"} late` : "Late"} compact />;
  const at = hm(i.at);
  if (i.on === today) return <StatusChip state="waiting" words={at ?? "Today"} compact />;
  return i.on ? <Fact icon="week">{dateWords(i.on)}{at ? `, ${at}` : ""}</Fact> : <Fact icon="week">No date</Fact>;
}

/** The day's lessons as one strip in their subjects' colours: they are the day's shape, not jobs to tick off. */
function Lessons({ list, looks }: { list: readonly Item[]; looks: ReadonlyMap<string, Look> }) {
  if (!list.length) return null;
  return (
    <ol className="b-lessons" data-block="Lessons" aria-label="Lessons">
      {list.map((i) => {
        const look = looks.get(i.title);
        return (
          <li key={i.key} data-subject={look ?? "fixed"}>
            <Link href={lessonHref(i)} data-lesson={i.ref}>
              <Icon name={look ?? "break"} size={18} />
              <b>{hm(i.at)}</b>
              <span>{i.title}</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

const GROUP_ICON: Record<OnMeBucket, { icon: IconName; state: string }> = { late: { icon: "late", state: "late" }, today: { icon: "today", state: "wait" }, tomorrow: { icon: "week", state: "quiet" }, later: { icon: "fortnight", state: "quiet" } };

export function OnMe({ rows, asked, tag, type, today, me, people, events, tickets, names, looks, now }: { rows: readonly OnMeRow[]; asked: readonly TaskLine[] | null; tag: Tag; type: Type | null; today: string; me: string; people: readonly { id: string; name: string }[]; events: readonly EventLine[]; tickets: readonly Ticket[]; names: ReadonlyMap<number, string>; looks: ReadonlyMap<string, Look>; now: number }) {
  const types = new Map(tickets.map((t) => [t.id, t]));
  const wrote = (i: Item) => (i.kind === "ticket" ? names.get(types.get(i.ref)?.conversation ?? -1) : undefined);
  const every = items(rows);
  const all = every.filter((i) => i.kind !== "lesson");
  const lessons = every.filter((i) => i.kind === "lesson");
  const dated = tag === "asked" ? (asked ?? []).map(askedItem) : narrow(all, tag);
  const list = type ? dated.filter((i) => TYPE_OF[i.kind] === type) : dated;
  const shows = (b: OnMeBucket) => tag !== "asked" && !type && (tag === "all" || tag === b);
  const cols: Column<Item>[] = [
    {
      key: "item",
      label: "What",
      keep: true,
      value: (i) => i.title,
      line: true,
      cell: (i) => (
        <CueRow cue={cueOf(i, types)} title={<Name i={i} />}>
          {i.urgent ? <StatusChip state="doNow" words="Urgent" compact /> : null}
          {i.kind === "task" && (i.extra.state === "doing" || i.extra.state === "waiting") ? <StatusChip state={TONE_STATE[i.extra.state].s} words={TONE_STATE[i.extra.state].w} compact /> : null}
          {i.kind === "task" && i.extra.event_id ? <Fact icon="event"><Link href={`/work/events/${String(i.extra.event_id)}`}>{str(i.extra.event)}</Link></Fact> : null}
          {i.kind !== "task" && i.detail ? (/^(PG|N|K\d|G\d+)\b/.test(i.detail) ? <GradeChip grade={i.detail.split(" ")[0]} label={i.detail.split(" · ")[0]} /> : <Fact icon="class">{i.detail}</Fact>) : null}
          {wrote(i) ? <Fact icon="parent">{wrote(i)}</Fact> : null}
          {i.kind === "upload" && i.n ? <Fact icon="scan">{i.n} {i.n === 1 ? "copy" : "copies"}</Fact> : null}
          {tag === "asked" && i.detail ? <Fact icon="child">{i.detail}</Fact> : null}
        </CueRow>
      ),
    },
    { key: "due", label: "When", keep: true, status: true, width: "10rem", value: (i) => i.on, cell: (i) => <When i={i} today={today} now={now} types={types} /> },
  ];
  const label = (t: Tag) => ({ all: "All", late: "Late", today: "Today", tomorrow: "Tomorrow", later: "Later", asked: "Asked by me" })[t];
  const count = (t: Tag) => (t === "asked" ? (asked ? asked.length : undefined) : narrow(all, t).length);
  const href = (to: { tag?: Tag; type?: Type | null }) => {
    const p = new URLSearchParams({ show: "onme" });
    const t = to.tag ?? tag;
    const y = to.type === undefined ? type : to.type;
    if (t !== "all") p.set("tag", t);
    if (y) p.set("type", y);
    return `/my-day?${p}`;
  };
  const buckets = (["late", "today", "tomorrow", "later"] as const).map((key) => ({ key, rows: list.filter((i) => i.bucket === key), lessons: shows(key) ? lessons.filter((i) => i.bucket === key) : [] })).filter((g) => g.rows.length || g.lessons.length);
  return (
    <div data-on-me="" data-tag={tag} className="b-jobs">
      <PhoneCard />
      <div className="b-jobs-bar">
        <FilterBar
          action="/my-day"
          unboxed
          keep={{ show: "onme", type: type ?? undefined }}
          filters={[]}
          segments={{
            name: "tag",
            label: "Show",
            value: tag,
            all: { value: "all", label: label("all"), count: all.length },
            options: TAGS.filter((t) => t !== "all").map((t) => ({ value: t, label: label(t), count: count(t), state: t === "late" ? ("act" as const) : undefined })),
          }}
        />
        <AddJob people={people} me={me} />
      </div>
      {tag === "asked" ? null : (
        <nav className="b-cuebar" aria-label="Kind of job">
          {TYPES.map((y) => {
            const n = narrow(all, tag).filter((i) => TYPE_OF[i.kind] === y).length;
            if (!n && type !== y) return null;
            return (
              <Link key={y} href={href({ type: type === y ? null : y })} aria-current={type === y ? "true" : undefined} data-area={CUES[TYPE_LOOK[y].cue].area} data-type={y}>
                <CueTile cue={TYPE_LOOK[y].cue} />
                <b>{n}</b>
                {n === 1 ? TYPE_LOOK[y].one : TYPE_LOOK[y].words}
                {type === y ? <Icon name="close" size={16} /> : null}
              </Link>
            );
          })}
        </nav>
      )}
      {buckets.map((g) => (
        <section key={g.key} aria-label={tag === "asked" ? "Asked by me" : HOME[g.key]} className="b-jobs-g" data-block="Jobs">
          <h2 className="b-jobs-h" data-group={g.key} data-state={GROUP_ICON[g.key].state}>
            <Icon name={GROUP_ICON[g.key].icon} size={18} />
            {tag === "asked" ? "Asked by me" : HOME[g.key]}
            <span>{g.rows.length}</span>
          </h2>
          <Lessons list={g.lessons} looks={looks} />
          {g.rows.length ? <DataTable label={HOME[g.key]} columns={cols} rows={g.rows} rowKey={(i) => i.key} limit={g.rows.length} tone={() => undefined} tableClass="b-cuelist" actions={(i) => <Act i={i} asked={tag === "asked"} />} actionsWidth="8rem" wide /> : null}
        </section>
      ))}
      {buckets.length ? null : <EmptyState>{tag === "asked" ? "Nothing you asked for is waiting." : "All done."}</EmptyState>}
      {events.length ? (
        <Section title="My events" count={events.length} label="My events">
          <ul className="b-events" data-my-events="">
            {events.map((e) => (
              <li key={e.id}>
                <CueRow lead={<DayTile date={e.on_date} />} title={<Link href={`/work/events/${e.id}`}>{e.name}</Link>}>
                  <WorkBar done={e.done} late={e.late} of={e.tasks} />
                </CueRow>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}
