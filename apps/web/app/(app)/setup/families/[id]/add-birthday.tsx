"use client";

import { startTransition, useActionState, useState } from "react";
import { Notice } from "@/components/parts";
import { addBirthday } from "./actions";

/** Add birthday (ADR 0248 item 1): shown only where a child has none. A button opens one date field under the row; a saved
 *  birthday closes it and the page shows "on record". */
export function AddBirthday({ child, first }: { child: string; first: string }) {
  const [open, setOpen] = useState(false);
  const [said, act, busy] = useActionState(async (before: Parameters<typeof addBirthday>[0], form: FormData) => {
    const got = await addBirthday(before, form);
    if (got?.ok) setOpen(false);
    return got;
  }, null);
  if (said?.ok) return <Notice tone="neem">{said.said}</Notice>;
  return (
    <div>
      <button type="button" className="b-btn" aria-expanded={open} onClick={() => setOpen(!open)} aria-label={`Add birthday ${first}`}>
        Add birthday
      </button>
      {open ? (
        <form
          aria-label={`${first}'s birthday`}
          className="mt-3 grid gap-3 text-[length:var(--text-label)]"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            startTransition(() => act(data));
          }}
        >
          {said && !said.ok ? (
            <Notice tone="terracotta" alert>
              {said.said}
            </Notice>
          ) : null}
          <input type="hidden" name="child" value={child} />
          <label className="grid gap-1">
            Birthday
            <input type="date" name="birthday" className="input" required />
          </label>
          <button type="submit" className="b-act b-act-sm" disabled={busy}>
            Save birthday
          </button>
        </form>
      ) : null}
    </div>
  );
}
