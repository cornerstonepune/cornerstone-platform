"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { addRole, type Saved } from "./actions";

/** "New role": a name and the role to copy its rights and reach from (`role_add`); the page opens on the new role. */
export function NewRole({ copyFrom }: { copyFrom: { code: string; label: string }[] }) {
  const [said, act, busy] = useActionState<Saved, FormData>(addRole, null);
  const field = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
  return (
    <details className="grid gap-[var(--space-2)]">
      <summary className="cursor-pointer font-semibold">New role</summary>
      <form action={act} className="mt-[var(--space-2)] flex flex-wrap items-end gap-[var(--space-2)]">
        <label className="grid gap-[var(--space-1)]">
          <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Its name</span>
          <input name="label" required className={field} />
        </label>
        <label className="grid gap-[var(--space-1)]">
          <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Copy from</span>
          <select name="copy" className={field} defaultValue={copyFrom[0]?.code}>
            {copyFrom.map((r) => (
              <option key={r.code} value={r.code}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" disabled={busy}>
          Add the role
        </Button>
        {said && !said.ok ? <p role="alert">{said.said}</p> : null}
      </form>
    </details>
  );
}
