"use client";

// Today's "Note" button (ADR 0263): the child page's observation door (ADR 0240) opened from Today, with the child chosen first from her
// classes. Same fields, same server action, same checks; the day is today. Photos are not kept yet (no photo store for notes), and the
// window says so rather than offering a camera that saves nothing.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import type { Area } from "@/lib/observations";
import { addObservation, type Said } from "../growth/[id]/observe-actions";
import { FIELD, Fields, LABEL, SaidLine } from "../growth/[id]/observe";

export type NoteChild = { id: string; name: string; klass: string };

export function NoteButton({ kids, areas, today }: { kids: readonly NoteChild[]; areas: Area[]; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Said | null>(null);
  const classes = [...new Set(kids.map((k) => k.klass))];
  return (
    <>
      <ActionButton kind="make" primary type="button" onClick={() => (setSaid(null), setOpen(true))} data-note-open="">
        Note about a child
      </ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title="What you saw a child do">
        <form
          className="grid gap-[var(--space-3)]"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            data.set("on", today);
            go(async () => {
              const r = await addObservation(data);
              setSaid(r);
              if (r.ok) {
                setOpen(false);
                router.refresh();
              }
            });
          }}
        >
          <label className={LABEL}>
            Child
            <select name="child" required defaultValue="" className={FIELD} data-note-child="">
              <option value="" disabled>
                Choose
              </option>
              {classes.map((c) => (
                <optgroup key={c} label={c}>
                  {kids
                    .filter((k) => k.klass === c)
                    .map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
          <Fields areas={areas} />
          <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]" data-note-photo="">
            Saved for today. Photos cannot be added yet: the school has no photo store for notes. Parents never see a single note.
          </p>
          <SaidLine said={said} />
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <ActionButton kind="sign" primary disabled={busy}>
              {busy ? "Saving…" : "Save note"}
            </ActionButton>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </Dialog>
      {said?.ok && !open ? (
        <p role="status" className="m-0 text-[var(--state-ok)]" data-note-saved="">
          {said.said}
        </p>
      ) : null}
    </>
  );
}
