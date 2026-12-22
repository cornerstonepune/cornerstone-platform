"use client";

import { useState } from "react";
import { Dialog } from "@/components/dialog";
import { ActionButton } from "@/components/ui/action";
import { addEventTask } from "../../events-actions";

/** "Add a task": one button on the event; the form opens over the plan, so the plan itself is what the page shows. */
export function AddTask({ event, staff }: { event: string; staff: readonly { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionButton kind="make" primary type="button" onClick={() => setOpen(true)} data-add-task>
        Add a task
      </ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add a task">
        <form action={addEventTask} aria-label="Add a task" className="grid gap-[var(--space-3)]" data-quick-add>
          <input type="hidden" name="event" value={event} />
          <label className="grid gap-[var(--space-1)]">
            New task
            <input name="title" required maxLength={200} className="input" autoComplete="off" placeholder="Book the hall and sound" />
          </label>
          <label className="grid gap-[var(--space-1)]">
            Owner
            <select name="owner" className="select" defaultValue="">
              <option value="">Nobody yet</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-[var(--space-1)]">
            Due
            <input name="due" type="date" className="input" />
          </label>
          <label className="flex min-h-[var(--tap)] items-center gap-[var(--space-1)]">
            <input type="checkbox" name="urgent" /> Urgent
          </label>
          <span>
            <ActionButton kind="make">Add task</ActionButton>
          </span>
        </form>
      </Dialog>
    </>
  );
}
