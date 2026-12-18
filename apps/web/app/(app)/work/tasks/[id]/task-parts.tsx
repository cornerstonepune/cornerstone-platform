"use client";

// A task's controls (ADR 0260): the state buttons, Done with its must-send check, the edit window and the reply box.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import type { Task } from "@/lib/work";
import { editTask, markDone, sendMessage, setState, type Said } from "./task-actions";

const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";

function Say({ said }: { said: Said | null }) {
  if (!said) return null;
  return <p role={said.ok ? "status" : "alert"} className={`m-0 ${said.ok ? "text-[var(--state-ok)]" : "text-[var(--state-late)]"}`}>{said.said}</p>;
}

export function StateControl({ id, state }: { id: string; state: string }) {
  const router = useRouter();
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Said | null>(null);
  return (
    <div className="grid gap-[var(--space-1)]">
      <div role="group" aria-label="State" className="flex flex-wrap gap-[var(--space-1)]">
        {(["todo", "doing", "waiting"] as const).map((s) => (
          <Button key={s} type="button" size="sm" variant={s === state ? "default" : "outline"} aria-pressed={s === state} disabled={busy} data-state-button={s}
            onClick={() => go(async () => { const r = await setState(id, s); setSaid(r); if (r.ok) router.refresh(); })}>
            {{ todo: "To do", doing: "Doing", waiting: "Waiting" }[s]}
          </Button>
        ))}
      </div>
      {said && !said.ok ? <Say said={said} /> : null}
    </div>
  );
}

export function DoneButton({ id, must }: { id: string; must: { id: string; title: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Said | null>(null);
  return (
    <>
      <ActionButton kind="check" primary type="button" onClick={() => (setSaid(null), setOpen(true))} data-task-done>Done</ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title={must.length ? "Did everything go out?" : "Mark this done"}>
        <form
          className="grid gap-[var(--space-3)]"
          onSubmit={(e) => {
            e.preventDefault();
            go(async () => {
              const r = await markDone(id, sent, note);
              setSaid(r);
              if (r.ok) { setOpen(false); router.refresh(); }
            });
          }}
        >
          {must.length ? (
            <fieldset className="m-0 grid gap-[var(--space-1)] border-0 p-0">
              <legend className="text-[length:var(--text-label)] text-[var(--ink-muted)]">This task has {must.length === 1 ? "a document" : `${must.length} documents`} that must go out</legend>
              {must.map((d) => (
                <label key={d.id} className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)]">
                  <input type="checkbox" checked={sent.includes(d.id)} onChange={(e) => setSent(e.target.checked ? [...sent, d.id] : sent.filter((x) => x !== d.id))} /> Sent: {d.title}
                </label>
              ))}
            </fieldset>
          ) : null}
          <label className={LABEL}>
            If something did not go out, say why
            <textarea name="note" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={`${FIELD} py-[var(--space-1)]`} />
          </label>
          <Say said={said} />
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <ActionButton kind="check" primary disabled={busy}>{busy ? "Saving…" : "Done"}</ActionButton>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Not yet</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

export function EditTask({ task, staff, runs }: { task: Task; staff: { id: string; name: string }[]; runs: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Said | null>(null);
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => (setSaid(null), setOpen(true))} data-task-edit>{runs ? "Change this task" : "Change the date"}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Change this task">
        <form
          className="grid gap-[var(--space-3)]"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const set: Parameters<typeof editTask>[1] = { due_on: String(f.get("due_on") || "") || null, due_time: String(f.get("due_time") || "") || null };
            if (runs) Object.assign(set, { title: String(f.get("title") ?? ""), owner_id: String(f.get("owner") || "") || null, urgent: f.get("urgent") === "on" });
            go(async () => {
              const r = await editTask(task.id, set);
              setSaid(r);
              if (r.ok) { setOpen(false); router.refresh(); }
            });
          }}
        >
          {runs ? (
            <>
              <label className={LABEL}>Title<input name="title" required maxLength={200} defaultValue={task.title} className={FIELD} /></label>
              <label className={LABEL}>Give to
                <select name="owner" defaultValue={task.owner_id ?? ""} className={FIELD}>
                  <option value="">Nobody yet</option>
                  {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            </>
          ) : null}
          <div className="grid gap-[var(--space-3)] sm:grid-cols-2">
            <label className={LABEL}>Due date<input name="due_on" type="date" defaultValue={task.due_on ?? ""} className={FIELD} /></label>
            <label className={LABEL}>Due time (optional)<input name="due_time" type="time" defaultValue={task.due_time?.slice(0, 5) ?? ""} className={FIELD} /></label>
          </div>
          {runs ? <label className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)]"><input type="checkbox" name="urgent" defaultChecked={task.urgent} /> Urgent</label> : null}
          <Say said={said} />
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <ActionButton kind="make" primary disabled={busy}>{busy ? "Saving…" : "Save"}</ActionButton>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

export function ChatBox({ id }: { id: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Said | null>(null);
  return (
    <form
      aria-label="Write a message"
      className="grid gap-[var(--space-1)]"
      onSubmit={(e) => {
        e.preventDefault();
        go(async () => {
          const r = await sendMessage(id, text, crypto.randomUUID());
          setSaid(r);
          if (r.ok) { setText(""); router.refresh(); }
        });
      }}
    >
      <label className={LABEL}>
        Reply
        <textarea name="body" rows={2} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} className={`${FIELD} py-[var(--space-1)]`} placeholder="Write a message" />
      </label>
      <Say said={said} />
      <div><ActionButton kind="send" primary disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send"}</ActionButton></div>
    </form>
  );
}
