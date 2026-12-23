"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { Dialog } from "@/components/dialog";
import { ActionButton } from "@/components/ui/action";
import { useNew } from "@/lib/use-new";
import { addTask } from "./on-me-actions";

/** One line to make a task: what, for whom, by when (ADR 0260). The owner is chosen in the list, never read out of the words. */
export function QuickAdd({ people, me, to = me }: { people: readonly { id: string; name: string }[]; me: string; /** who it starts on */ to?: string }) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [said, act, busy] = useActionState(addTask, null);
  useEffect(() => {
    if (said?.ok) form.current?.reset();
  }, [said]);
  return (
    <form ref={form} action={act} aria-label="Add a task" className="flex flex-wrap items-end gap-[var(--space-2)]" data-on-me-add>
      <label htmlFor={`${id}-title`} className="grid min-w-0 basis-full gap-[var(--space-0)] text-[length:var(--text-label)]">
        Add a task
        <input id={`${id}-title`} name="title" className="input" autoComplete="off" required placeholder="What, for whom, by when" />
      </label>
      <label htmlFor={`${id}-owner`} className="grid gap-[var(--space-0)] text-[length:var(--text-label)]">
        For
        <select id={`${id}-owner`} name="owner" className="select" defaultValue={to}>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id === me ? "Me" : p.name}
            </option>
          ))}
        </select>
      </label>
      <label htmlFor={`${id}-due`} className="grid gap-[var(--space-0)] text-[length:var(--text-label)]">
        By
        <input id={`${id}-due`} name="due" type="date" className="input" />
      </label>
      <button type="submit" className="b-btn" disabled={busy}>
        Add
      </button>
      {said ? (
        <p role="status" className="b-caption w-full" data-said={said.ok ? "ok" : "no"}>
          {said.said}
        </p>
      ) : null}
    </form>
  );
}

/** "Add a job": one button on the list; the form opens over the page, so the list itself is the first thing on a phone. On a member of staff's
 *  own page (`to`) it is "Give a job", and starts on them. */
export function AddJob({ people, me, to }: { people: readonly { id: string; name: string }[]; me: string; to?: string }) {
  const [open, setOpen] = useNew("job"); // the menu's New, Job for someone, opens My jobs with this window open (ADR 0293)
  return (
    <>
      <ActionButton kind="make" primary={!to} type="button" onClick={() => setOpen(true)} data-add-job>
        {to ? "Give a job" : "Add a job"}
      </ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title={to ? "Give a job" : "Add a job"}>
        <QuickAdd people={people} me={me} to={to} />
      </Dialog>
    </>
  );
}
