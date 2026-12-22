"use client";

// The edit-then-confirm window of a set-up page (first on Setup › Tickets, ADR 0233; Finance setup too, ADR 0281): a row's fields, then what the
// save changes in words, then the write. Nothing is written before "Yes".
import { useState } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";

export type Saved = { ok: boolean; said: string };
export const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
export const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";

/** The edit-then-confirm window. `changes`: what the save changes, in words (none: nothing to save). */
export function EditWindow({ open, onClose, title, children, changes, reason, setReason, save, busy, said, confirmLabel, whyNeeded, keeps }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; changes: string[]; reason: string; setReason: (s: string) => void; save: () => void; busy: boolean; said: Saved | null; confirmLabel: string; /** What the why must say; the save waits for it. Left out, the why is optional. */ whyNeeded?: string; /** Where the change is kept, for a write that is not in the change log; with no `whyNeeded`, no why is asked for. */ keeps?: string }) {
  const [asking, setAsking] = useState(false);
  const close = () => (setAsking(false), onClose());
  return (
    <Dialog open={open} onClose={close} title={asking ? `${title}: confirm` : title}>
      {asking ? (
        <div className="grid gap-[var(--space-3)]">
          <ul className="m-0 grid gap-[var(--space-1)] pl-[var(--space-4)]" data-changes>
            {changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">{keeps ?? "This is kept in the change log with your name."}</p>
          {keeps && !whyNeeded ? null : <label className={LABEL}>
            {whyNeeded ?? "Why (optional)"}
            <input value={reason} onChange={(e) => setReason(e.target.value)} className={FIELD} maxLength={200} />
          </label>}
          {said && !said.ok ? <p role="alert" className="m-0 text-[var(--state-late)]">{said.said}</p> : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button type="button" disabled={busy || (!!whyNeeded && !reason.trim())} onClick={save}>
              {confirmLabel}
            </Button>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              Back
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="grid gap-[var(--space-3)]"
          onSubmit={(e) => {
            e.preventDefault();
            if (changes.length) setAsking(true);
          }}
        >
          {children}
          {!changes.length ? <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">Nothing is changed yet.</p> : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button type="submit" disabled={!changes.length}>
              Save
            </Button>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
