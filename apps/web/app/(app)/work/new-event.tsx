"use client";

// Work › Events' New event window (SO-work-new-event, ADR 0260): name, date, owner, then where to start (a playbook, last year's event, or
// blank). The tasks that would be made are shown first, each with who gets it (changeable) and a tick to leave it out; nothing is made
// until "Make the event". The preview is asked of the database again whenever the start or the date changes.
import { DAY_MONTH, dashed } from "@/lib/week";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { DataTable } from "@/components/data-table";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { useNew } from "@/lib/use-new";
import { makeEvent, previewEvent } from "./events-actions";
import type { PreviewLine } from "@/lib/work";
import type { Column } from "@/lib/ux-rules";

const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";

type Start = "playbook" | "last" | "blank";
type Mine = { owner: string; skip: boolean; title: string };

const weeks = (d: number) => (d > 7 ? `${Math.ceil(d / 7)} weeks before` : d > 0 ? "1 week before" : d === 0 ? "On the day" : "After");
const shortDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }).replace(DAY_MONTH, dashed);
const key = (l: PreviewLine, i: number) => `${l.step_id ?? ""}|${l.task_id ?? ""}|${i}`;

export function NewEvent({ playbooks, events, staff }: { playbooks: { id: string; name: string; steps: number; used: number }[]; events: { id: string; name: string; on_date: string; tasks: number }[]; staff: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useNew("event"); // the menu's New, Event, opens Events with this window open (ADR 0293)
  const [name, setName] = useState("");
  const [on, setOn] = useState("");
  const [owner, setOwner] = useState("");
  const [start, setStart] = useState<Start>(playbooks.length ? "playbook" : "blank");
  const [pb, setPb] = useState(playbooks[0]?.id ?? "");
  const [last, setLast] = useState(events[0]?.id ?? "");
  const [lines, setLines] = useState<PreviewLine[]>([]);
  const [mine, setMine] = useState<Record<string, Mine>>({});
  const [said, setSaid] = useState<{ ok: boolean; said: string } | null>(null);
  const [busy, go] = useTransition();
  const [reading, read] = useTransition();
  const asked = useRef(0);

  // the preview, again whenever the start or the date changes
  useEffect(() => {
    if (!open) return;
    const n = ++asked.current;
    const from = start === "playbook" ? { playbook: pb || null, event: null } : start === "last" ? { playbook: null, event: last || null } : null;
    if (!from || !on || (!from.playbook && !from.event)) return;
    read(async () => {
      const r = await previewEvent(from, on);
      if (n !== asked.current) return;
      setLines(r.lines);
      setMine(Object.fromEntries(r.lines.map((l, i) => [key(l, i), { owner: l.owner_id ?? "", skip: false, title: l.title }])));
      setSaid(r.ok ? null : r);
    });
  }, [open, start, pb, last, on]);

  // the lines belong to the start and date they were asked for; with none chosen there are none
  const ready = start !== "blank" && !!on && (start === "playbook" ? !!pb : !!last);
  const shownLines = ready ? lines : [];
  const make = () =>
    go(async () => {
      const assign = shownLines.map((l, i) => {
        const m = mine[key(l, i)] ?? { owner: l.owner_id ?? "", skip: false, title: l.title };
        return { step_id: l.step_id, task_id: l.task_id, owner_id: m.owner || null, title: m.title, skip: m.skip };
      });
      const r = await makeEvent({ name, on, owner, playbook: start === "playbook" ? pb || null : null, event: start === "last" ? last || null : null, assign });
      if (r.ok) {
        setOpen(false);
        router.push(`/work/events/${r.said}`);
      } else setSaid(r);
    });
  const cols: Column<PreviewLine & { k: string }>[] = [
    { key: "when", label: "When", width: "9rem", keep: true, value: (l) => weeks(l.days_before) },
    { key: "task", label: "Task", keep: true, value: (l) => l.title },
    { key: "role", label: "Role", width: "9rem", value: (l) => l.role_label },
    {
      key: "to",
      label: "Goes to",
      width: "12rem",
      keep: true,
      value: (l) => mine[l.k]?.owner ?? l.owner_id,
      cell: (l) => {
        const m = mine[l.k] ?? { owner: l.owner_id ?? "", skip: false, title: l.title };
        return (
          <select aria-label={`Who gets: ${l.title}`} value={m.owner} disabled={m.skip} onChange={(e) => setMine({ ...mine, [l.k]: { ...m, owner: e.target.value } })} className={FIELD}>
            <option value="">Nobody yet</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        );
      },
    },
    { key: "due", label: "Due", width: "6rem", num: true, keep: true, value: (l) => l.due_on, cell: (l) => <span className="whitespace-nowrap">{shortDay(l.due_on)}</span> },
    {
      key: "skip",
      label: "Leave out",
      width: "6rem",
      keep: true,
      value: (l) => (mine[l.k]?.skip ? "yes" : "no"),
      cell: (l) => (
        <label className="inline-flex min-h-[var(--tap)] min-w-[var(--tap)] items-center justify-center">
          <input type="checkbox" aria-label={`Leave out: ${l.title}`} checked={mine[l.k]?.skip ?? false} onChange={(e) => setMine({ ...mine, [l.k]: { ...(mine[l.k] ?? { owner: l.owner_id ?? "", title: l.title }), skip: e.target.checked } })} />
        </label>
      ),
    },
  ];
  const kept = shownLines.filter((l, i) => !mine[key(l, i)]?.skip).length;

  return (
    <>
      <ActionButton kind="make" primary type="button" onClick={() => (setSaid(null), setOpen(true))} data-new-event>
        New event
      </ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title="New event" wide>
        <form
          className="grid gap-[var(--space-3)]"
          aria-label="New event"
          onSubmit={(e) => {
            e.preventDefault();
            make();
          }}
        >
          <div className="grid gap-[var(--space-3)] sm:grid-cols-[2fr_1fr_1fr]">
            <label className={LABEL}>
              Name
              <input name="name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={FIELD} placeholder="Annual Day" />
            </label>
            <label className={LABEL}>
              Date
              <input name="on" type="date" required value={on} onChange={(e) => setOn(e.target.value)} className={FIELD} />
            </label>
            <label className={LABEL}>
              Owner
              <select name="owner" required value={owner} onChange={(e) => setOwner(e.target.value)} className={FIELD}>
                <option value="">Choose…</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className="m-0 grid gap-[var(--space-2)] border-0 p-0">
            <legend className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Start from</legend>
            <label className="flex min-h-[var(--tap)] flex-wrap items-center gap-[var(--space-2)]">
              <input type="radio" name="start" checked={start === "playbook"} onChange={() => setStart("playbook")} disabled={!playbooks.length} /> A playbook
              {start === "playbook" ? (
                <select aria-label="Playbook" value={pb} onChange={(e) => setPb(e.target.value)} className={FIELD}>
                  {playbooks.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.steps} steps · used {p.used} {p.used === 1 ? "time" : "times"}
                    </option>
                  ))}
                </select>
              ) : null}
            </label>
            <label className="flex min-h-[var(--tap)] flex-wrap items-center gap-[var(--space-2)]">
              <input type="radio" name="start" checked={start === "last"} onChange={() => setStart("last")} disabled={!events.length} /> Last year&rsquo;s event
              {start === "last" ? (
                <select aria-label="Last year's event" value={last} onChange={(e) => setLast(e.target.value)} className={FIELD}>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name} · {ev.tasks} tasks · {shortDay(ev.on_date)}
                    </option>
                  ))}
                </select>
              ) : null}
            </label>
            <label className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)]">
              <input type="radio" name="start" checked={start === "blank"} onChange={() => setStart("blank")} /> Blank: add the tasks yourself
            </label>
          </fieldset>
          {start !== "blank" ? (
            <section aria-label="Preview" className="grid gap-[var(--space-2)]">
              <h3 className="m-0 text-[length:var(--text-title-section)] font-semibold">
                Preview: {on ? `${kept} tasks` : "choose the date"}
              </h3>
              <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">Dates count back from the event&rsquo;s date, people come from their roles. Change anything before you make the event.</p>
              {reading ? <p role="status" className="m-0">Working out the tasks…</p> : null}
              {shownLines.length ? (
                <DataTable<PreviewLine & { k: string }>
                  label="Tasks the event would get"
                  columns={cols}
                  rows={shownLines.map((l, i) => ({ ...l, k: key(l, i) }))}
                  rowKey={(l) => l.k}
                  limit={shownLines.length}
                  tone={() => undefined}
                  wide
                />
              ) : on && !reading ? (
                <p className="m-0 text-[var(--ink-muted)]">This start has no tasks.</p>
              ) : null}
            </section>
          ) : null}
          {said ? (
            <p role={said.ok ? "status" : "alert"} className={`m-0 ${said.ok ? "text-[var(--state-ok)]" : "text-[var(--state-late)]"}`}>
              {said.said}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <ActionButton kind="make" primary disabled={busy || reading}>
              {busy ? "Making…" : "Make the event"}
            </ActionButton>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
