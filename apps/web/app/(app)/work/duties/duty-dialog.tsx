"use client";

// Work › Duties' Add and Change window (SO-work-duties, ADR 0263): what the duty is, where, the days of the week, from when to when, and who.
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { saveDuty, type Said } from "./actions";

const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";
const DAYS = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
] as const;

export type DutyValue = { id: string; title: string; place: string | null; weekdays: number[]; starts_at: string; ends_at: string | null; staff_id: string };

export function DutyDialog({ staff, duty, primary }: { staff: { id: string; name: string }[]; duty?: DutyValue; primary?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [said, act, busy] = useActionState<Said | null, FormData>(saveDuty, null);
  const [seen, setSeen] = useState<Said | null>(null);
  useEffect(() => {
    if (said && said !== seen) {
      setSeen(said);
      if (said.ok) {
        setOpen(false);
        router.refresh();
      }
    }
  }, [said, seen, router]);
  const label = duty ? "Change" : "Add a duty";
  return (
    <>
      <ActionButton kind="make" primary={primary} type="button" small={!!duty} onClick={() => setOpen(true)} data-duty-open={duty ? "change" : "add"}>
        {label}
      </ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title={duty ? "Change the duty" : "Add a duty"}>
        <form action={act} className="grid gap-[var(--space-3)]" aria-label={duty ? "Change the duty" : "Add a duty"}>
          {duty ? <input type="hidden" name="duty" value={duty.id} /> : null}
          <label className={LABEL}>
            Duty
            <input name="title" required maxLength={120} defaultValue={duty?.title} className={FIELD} placeholder="Assembly" />
          </label>
          <label className={LABEL}>
            Where
            <input name="place" maxLength={120} defaultValue={duty?.place ?? ""} className={FIELD} placeholder="Main hall" />
          </label>
          <fieldset className="m-0 flex flex-wrap gap-[var(--space-2)] border-0 p-0">
            <legend className="mb-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]">Days</legend>
            {DAYS.map(([n, w]) => (
              <label key={n} className="inline-flex min-h-[var(--tap)] min-w-[var(--tap)] items-center justify-center gap-[var(--space-1)]">
                <input type="checkbox" name="day" value={n} defaultChecked={duty ? duty.weekdays.includes(n) : n <= 5} />
                {w}
              </label>
            ))}
          </fieldset>
          <div className="grid grid-cols-2 gap-[var(--space-3)]">
            <label className={LABEL}>
              From
              <input name="starts" type="time" required defaultValue={duty?.starts_at.slice(0, 5)} className={FIELD} />
            </label>
            <label className={LABEL}>
              Until
              <input name="ends" type="time" defaultValue={duty?.ends_at?.slice(0, 5) ?? ""} className={FIELD} />
            </label>
          </div>
          <label className={LABEL}>
            Who
            <select name="who" required defaultValue={duty?.staff_id ?? ""} className={FIELD}>
              <option value="">Choose…</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {said && !said.ok ? (
            <p role="alert" className="m-0 text-[var(--state-late)]">
              {said.said}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <ActionButton kind="make" primary disabled={busy}>
              {busy ? "Saving…" : "Save"}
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
