"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { addTask } from "./on-me-actions";

/** One line to make a task: what, for whom, by when (ADR 0260). The owner is chosen in the list, never read out of the words. */
export function QuickAdd({ people, me }: { people: readonly { id: string; name: string }[]; me: string }) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [said, act, busy] = useActionState(addTask, null);
  useEffect(() => {
    if (said?.ok) form.current?.reset();
  }, [said]);
  return (
    <form ref={form} action={act} aria-label="Add a task" className="flex flex-wrap items-end gap-[var(--space-2)]" data-on-me-add>
      <label htmlFor={`${id}-title`} className="grid min-w-0 flex-1 gap-[var(--space-0)] text-[length:var(--text-label)]">
        Add a task
        <input id={`${id}-title`} name="title" className="input" autoComplete="off" required placeholder="What, for whom, by when" />
      </label>
      <label htmlFor={`${id}-owner`} className="grid gap-[var(--space-0)] text-[length:var(--text-label)]">
        For
        <select id={`${id}-owner`} name="owner" className="select" defaultValue={me}>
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
