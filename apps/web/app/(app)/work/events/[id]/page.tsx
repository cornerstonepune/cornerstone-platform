import { notFound } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity-link";
import { Fold } from "@/components/fold";
import Link from "@/components/link";
import { Section } from "@/components/section";
import { SectionTabs } from "@/components/section-tabs";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { requireStaff } from "@/lib/auth";
import { myRights, needRight } from "@/lib/rights";
import { schoolToday } from "@/lib/school-clock";
import type { Column } from "@/lib/ux-rules";
import { STATE_WORDS, events, isLate, staffNames, tasks, type TaskLine } from "@/lib/work";
import { addEventTask, bulkTasks, setEvent } from "../../events-actions";

// Work › an event (ADR 0260, SO-work-event): the manager's view. Plan: the event's tasks by weeks before, with a bar for the ticked ones (give
// to, move dates, mark urgent, done) and a quick add. People: who has how much. Settings: rename, move the date, change the owner, mark done
// or cancelled. Anyone with Work reads it; only who runs the event (right `events`, or its owner) changes it, and the database checks again.
const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";
const UUID = /^[0-9a-f-]{36}$/;
const DAYS = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const DAY = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).replace("Sept", "Sep");
const LONG = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).replace("Sept", "Sep");
const weeksOf = (d: number | null) => (d === null ? "No date" : d > 7 ? `${Math.ceil(d / 7)} weeks before` : d > 0 ? "1 week before" : d === 0 ? "On the day" : "After");
const STATE_CHIP = { todo: "toDo", doing: "next", waiting: "waiting", done: "done" } as const;

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; said?: string; wrong?: string }> }) {
  await needRight("work");
  const me = await requireStaff();
  const { id } = await params;
  const asked = await searchParams;
  if (!UUID.test(id)) notFound();
  const [all, list, rights, today] = await Promise.all([events(), tasks("event", id), myRights(), schoolToday()]);
  const ev = all.find((e) => e.id === id);
  if (!ev) notFound();
  const runs = rights.includes("events") || ev.owner_id === me.id;
  const staff = runs ? await staffNames() : [];
  const tab = asked.tab === "people" ? "people" : "plan";
  const base = `/work/events/${id}`;

  // days before the event: the step's own, else counted from the due date
  const before = (t: TaskLine) => (t.days_before ?? (t.due_on ? DAYS(t.due_on, ev.on_date) : null));
  const sorted = [...list].sort((a, b) => (before(b) ?? -9999) - (before(a) ?? -9999) || (a.due_on ?? "").localeCompare(b.due_on ?? "") || a.title.localeCompare(b.title));
  const groups = [...new Set(sorted.map((t) => weeksOf(before(t))))];
  const late = list.filter((t) => isLate(t, today)).length;
  const toGo = DAYS(today, ev.on_date);
  const pct = ev.tasks ? Math.round((ev.done / ev.tasks) * 100) : 0;

  const plan: Column<TaskLine>[] = [
    {
      key: "task",
      label: "Task",
      keep: true,
      value: (t) => t.title,
      cell: (t) => (
        <span className="flex flex-wrap items-center gap-[var(--space-1)]">
          <Link href={`/work/tasks/${t.id}`} className={`font-semibold ${t.state === "done" ? "text-[var(--ink-muted)] line-through" : ""}`} data-open-task={t.id}>
            {t.title}
          </Link>
          {t.urgent && t.state !== "done" ? <StatusChip state="doNow" words="Urgent" compact /> : null}
        </span>
      ),
    },
    { key: "state", label: "State", width: "8rem", status: true, keep: true, value: (t) => t.state, cell: (t) => <StatusChip state={STATE_CHIP[t.state]} words={STATE_WORDS[t.state]} compact /> },
    { key: "owner", label: "Owner", width: "10rem", keep: true, value: (t) => t.owner ?? "Nobody yet", cell: (t) => (t.owner_id ? <EntityLink kind="staff" id={t.owner_id}>{t.owner ?? ""}</EntityLink> : <span className="text-[var(--ink-muted)]">Nobody yet</span>), tone: (t) => (!t.owner_id && t.state !== "done" ? "wait" : null) },
    { key: "due", label: "Due", width: "6rem", num: true, value: (t) => t.due_on, cell: (t) => <span className="whitespace-nowrap">{t.due_on ? DAY(t.due_on) : ""}</span>, tone: (t) => (isLate(t, today) ? "act" : null) },
    { key: "must", label: "Must send", width: "6rem", num: true, value: (t) => t.must_send },
  ];

  const people = (() => {
    const m = new Map<string, { id: string | null; name: string; open: number; late: number; done: number }>();
    for (const t of list) {
      const k = t.owner_id ?? "";
      const p = m.get(k) ?? { id: t.owner_id, name: t.owner ?? "Nobody yet", open: 0, late: 0, done: 0 };
      if (t.state === "done") p.done++;
      else {
        p.open++;
        if (isLate(t, today)) p.late++;
      }
      m.set(k, p);
    }
    return [...m.values()].sort((a, b) => b.late - a.late || b.open - a.open || a.name.localeCompare(b.name));
  })();
  const who: Column<(typeof people)[number]>[] = [
    { key: "who", label: "Person", keep: true, value: (p) => p.name, cell: (p) => (p.id ? <EntityLink kind="staff" id={p.id}>{p.name}</EntityLink> : <span className="text-[var(--ink-muted)]">{p.name}</span>) },
    { key: "open", label: "Open", width: "6rem", num: true, keep: true, value: (p) => p.open },
    { key: "late", label: "Late", width: "6rem", num: true, keep: true, value: (p) => p.late, tone: (p) => (p.late ? "act" : null) },
    { key: "done", label: "Done", width: "6rem", num: true, keep: true, value: (p) => p.done },
  ];

  const facts = `${LONG(ev.on_date)} · ${ev.state === "planning" ? (toGo === 0 ? "today" : toGo > 0 ? `${toGo} ${toGo === 1 ? "day" : "days"} to go` : `${-toGo} days ago`) : ev.state === "done" ? "done" : "cancelled"} · ${ev.playbook ? `from ${ev.playbook}` : "no playbook"} · ${ev.done} of ${ev.tasks} tasks done (${pct}%)${late ? ` · ${late} late` : ""}`;

  return (
    <Screen
      stage="Work"
      stageName={<Link href="/work">Events</Link>}
      title={ev.name}
      purpose={facts}
    >
      <SectionTabs
        part="work-event"
        label="This event"
        tabs={[
          { href: base, label: "Plan", count: list.filter((t) => t.state !== "done").length },
          { href: `${base}?tab=people`, label: "People" },
        ]}
      />
      <p className="m-0" data-event-owner>
        Owner: <EntityLink kind="staff" id={ev.owner_id}>{ev.owner ?? ""}</EntityLink>
      </p>
      {asked.said ? <p role="status" className="m-0 text-[var(--state-ok)]" data-said>{asked.said}</p> : null}
      {asked.wrong ? <p role="alert" className="m-0 text-[var(--state-late)]" data-said>{asked.wrong}</p> : null}

      {tab === "people" ? (
        <Section title="People" count={people.length} why="Who has what on this event: open, late and done tasks." label="People">
          {people.length ? <DataTable label="People on this event" columns={who} rows={people} rowKey={(p) => p.id ?? "none"} limit={people.length} tone={() => undefined} wide /> : <EmptyState>No tasks yet, so nobody is on this event.</EmptyState>}
        </Section>
      ) : (
        <>
          {runs ? (
            <form action={addEventTask} aria-label="Add a task" className="flex flex-wrap items-end gap-[var(--space-2)]" data-quick-add>
              <input type="hidden" name="event" value={id} />
              <label className={`${LABEL} min-w-48 flex-1`}>
                New task
                <input name="title" required maxLength={200} className={FIELD} placeholder="Book the hall and sound" />
              </label>
              <label className={LABEL}>
                Owner
                <select name="owner" className={FIELD} defaultValue="">
                  <option value="">Nobody yet</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={LABEL}>
                Due
                <input name="due" type="date" className={FIELD} />
              </label>
              <label className="flex min-h-[var(--tap)] items-center gap-[var(--space-1)]">
                <input type="checkbox" name="urgent" /> Urgent
              </label>
              <ActionButton kind="make">Add task</ActionButton>
            </form>
          ) : null}
          <Section title="Plan" count={list.length} why="Tasks by weeks before the event. Open one to see how to do it." label="Plan">
            {list.length ? (
              <DataTable
                label="Tasks of this event"
                columns={plan}
                rows={sorted}
                rowKey={(t) => t.id}
                limit={sorted.length}
                tone={() => undefined}
                wide
                folds={groups.map((g) => {
                  const rows = sorted.filter((t) => weeksOf(before(t)) === g);
                  return { key: g, head: `${g} · ${rows.length}`, open: true, rows };
                })}
                select={
                  runs
                    ? {
                        form: "event-pick",
                        name: "task",
                        value: (t) => t.id,
                        label: (t) => t.title,
                        noun: ["task", "tasks"],
                        action: bulkTasks,
                        actions: (
                          <>
                            <input type="hidden" name="event" value={id} />
                            <select name="owner" aria-label="Give to" className={FIELD} defaultValue="">
                              <option value="">Give to…</option>
                              {staff.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                            <Button type="submit" name="do" value="give" variant="outline">
                              Give to
                            </Button>
                            <input name="days" type="number" step={1} min={-365} max={365} aria-label="Move dates by days" placeholder="+/- days" className={`${FIELD} w-28`} />
                            <Button type="submit" name="do" value="move" variant="outline">
                              Move dates
                            </Button>
                            <Button type="submit" name="do" value="urgent" variant="outline">
                              Mark urgent
                            </Button>
                            <Button type="submit" name="do" value="done" variant="outline">
                              Done
                            </Button>
                          </>
                        ),
                      }
                    : undefined
                }
              />
            ) : (
              <EmptyState>{runs ? "No tasks yet. Add the first one above." : "No tasks on this event yet."}</EmptyState>
            )}
          </Section>
          {runs ? (
            <Fold summary="Event settings" id="settings">
              <form action={setEvent} aria-label="Event settings" className="grid gap-[var(--space-3)]">
                <input type="hidden" name="event" value={id} />
                <div className="grid gap-[var(--space-3)] sm:grid-cols-2">
                  <label className={LABEL}>
                    Name
                    <input name="name" required maxLength={120} defaultValue={ev.name} className={FIELD} />
                  </label>
                  <label className={LABEL}>
                    Date (a new date moves every task not done)
                    <input name="on" type="date" required defaultValue={ev.on_date} className={FIELD} />
                  </label>
                  <label className={LABEL}>
                    Owner
                    <select name="owner" defaultValue={ev.owner_id} className={FIELD}>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={LABEL}>
                    State
                    <select name="state" defaultValue={ev.state} className={FIELD}>
                      <option value="planning">Planning</option>
                      <option value="done">Done</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </label>
                </div>
                <div>
                  <ActionButton kind="check">Save</ActionButton>
                </div>
              </form>
            </Fold>
          ) : null}
        </>
      )}
    </Screen>
  );
}
