"use client";

// A child's observations, the windows (ADR 0240): Add observation (area, theme, colour, what was seen, the day), and a note's Details (put it
// right or withdraw it, saying why; close a red note's follow-up, saying what was done). The person who saw it chooses the area and colour;
// nothing is saved for them.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import type { Area, Observation, Signal } from "@/lib/observations";
import { addObservation, closeFollowUp, correctObservation, withdrawObservation, type Said } from "./observe-actions";

export const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
export const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";
const COLOURS: { value: Signal; words: string; hint: string; tone: string }[] = [
  { value: "green", words: "Strength", hint: "something done well", tone: "text-[var(--state-ok)]" },
  { value: "amber", words: "To support", hint: "something to help with", tone: "text-[var(--state-wait)]" },
  { value: "red", words: "Needs an adult", hint: "safety or distress: the coordinator follows up", tone: "text-[var(--state-late)]" },
];

export function SaidLine({ said }: { said: Said | null }) {
  if (!said) return null;
  return (
    <p role={said.ok ? "status" : "alert"} className={`m-0 ${said.ok ? "text-[var(--state-ok)]" : "text-[var(--state-late)]"}`}>
      {said.said}
    </p>
  );
}

/** Area, theme, colour and words: the same fields to add a note and to put one right. */
export function Fields({ areas, note }: { areas: Area[]; note?: Observation }) {
  const [area, setArea] = useState(note?.area ?? "");
  const themes = areas.find((a) => a.code === area)?.themes ?? [];
  return (
    <>
      <div className="grid gap-[var(--space-3)] sm:grid-cols-2">
        <label className={LABEL}>
          Area
          <select name="area" required value={area} onChange={(e) => setArea(e.target.value)} className={FIELD} data-obs-area>
            <option value="" disabled>
              Choose
            </option>
            {areas.map((a) => (
              <option key={a.code} value={a.code}>
                {a.words}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Theme (optional)
          <select name="theme" key={area} defaultValue={note?.area === area ? (note?.theme ?? "") : ""} className={FIELD} data-obs-theme>
            <option value="">None of these</option>
            {themes.map((t) => (
              <option key={t.code} value={t.code}>
                {t.words}
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="m-0 grid gap-[var(--space-1)] border-0 p-0">
        <legend className="mb-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]">How serious it is</legend>
        {COLOURS.map((c) => (
          <label key={c.value} className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)]">
            <input type="radio" name="signal" value={c.value} required defaultChecked={note?.signal === c.value} data-obs-signal={c.value} />
            <b className={c.tone}>{c.words}</b>
            <span className="text-[var(--ink-muted)]">{c.hint}</span>
          </label>
        ))}
      </fieldset>
      <label className={LABEL}>
        What you saw
        <textarea
          name="words"
          required
          minLength={3}
          maxLength={600}
          rows={3}
          defaultValue={note?.words ?? ""}
          className={`${FIELD} py-[var(--space-1)]`}
          placeholder="What the child did, in a sentence or two. Name only this child; health details belong in the office file."
          data-obs-words
        />
      </label>
    </>
  );
}

function useRun() {
  const router = useRouter();
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Said | null>(null);
  const run = (act: (f: FormData) => Promise<Said>, data: FormData, done?: () => void) =>
    go(async () => {
      const r = await act(data);
      setSaid(r);
      if (r.ok) {
        done?.();
        router.refresh();
      }
    });
  return { busy, said, setSaid, run };
}

/** `label`: the button's words (the child page's header says "Add a note": the council's "Note or photo" waits for photo storage). */
export function AddObservation({ child, name, areas, today, primary, label = "Add a note", header }: { child: string; name: string; areas: Area[]; today: string; primary?: boolean; label?: string; header?: boolean }) {
  const [open, setOpen] = useState(false);
  const { busy, said, setSaid, run } = useRun();
  return (
    <>
      <ActionButton kind="make" primary={primary} type="button" onClick={() => (setSaid(null), setOpen(true))} {...(header ? { "data-add-note": "" } : { "data-add-observation": "" })}>
        {label}
      </ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title={`What you saw ${name} do`}>
        <form
          className="grid gap-[var(--space-3)]"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            data.set("child", child);
            run(addObservation, data, () => setOpen(false));
          }}
        >
          <Fields areas={areas} />
          <label className={LABEL}>
            Day
            <input name="on" type="date" required max={today} defaultValue={today} className={`${FIELD} w-fit`} />
          </label>
          <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">
            Staff who teach {name} see it. A pattern shows only after 3 notes on 2 days. Parents never see a single note.
          </p>
          {header ? <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">Photos cannot be added yet: the school has no safe store for them. Write what you saw.</p> : null}
          <SaidLine said={said} />
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <ActionButton kind="sign" primary disabled={busy}>
              {busy ? "Saving…" : "Save observation"}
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

export function ObservationDetails({ child, note, areas, area, theme }: { child: string; note: Observation; areas: Area[]; area: string; theme: string | null }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"see" | "correct" | "withdraw">("see");
  const { busy, said, setSaid, run } = useRun();
  const send = (act: (f: FormData) => Promise<Said>) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    data.set("id", note.id);
    data.set("child", child);
    run(act, data, () => setOpen(false));
  };
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => (setSaid(null), setMode("see"), setOpen(true))} data-obs-details={note.id}>
        Details
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={theme ? `${area} · ${theme}` : area}>
        <div className="grid gap-[var(--space-3)]">
          <p className="m-0">{note.words ?? "A note that needs an adult. Its words are kept to the class educators and the coordinator."}</p>
          <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">
            {note.by_name ?? "Someone"}
            {note.corrected ? " · corrected" : ""}
            {note.pattern ? ` · one of ${note.same_n} like it on ${note.same_days} days: a pattern` : ""}
          </p>
          {note.follow_up === "closed" && note.follow_up_note ? (
            <p className="m-0">
              <b>Follow-up closed{note.closed_by ? ` by ${note.closed_by}` : ""}:</b> {note.follow_up_note}
            </p>
          ) : null}
          {note.may_close ? (
            <form className="grid gap-[var(--space-2)]" onSubmit={send(closeFollowUp)}>
              <label className={LABEL}>
                What was done
                <textarea name="note" required maxLength={600} rows={2} className={`${FIELD} py-[var(--space-1)]`} placeholder="Spoke with both families the same day" />
              </label>
              <ActionButton kind="sign" disabled={busy} data-obs-close>
                Close the follow-up
              </ActionButton>
            </form>
          ) : null}
          {note.may_change && mode === "see" ? (
            <div className="flex flex-wrap gap-[var(--space-2)]">
              <Button type="button" variant="outline" onClick={() => setMode("correct")}>
                Correct it
              </Button>
              <Button type="button" variant="outline" onClick={() => setMode("withdraw")}>
                Withdraw it
              </Button>
            </div>
          ) : null}
          {mode === "correct" ? (
            <form className="grid gap-[var(--space-3)]" onSubmit={send(correctObservation)}>
              <Fields areas={areas} note={note} />
              <label className={LABEL}>
                Why it is corrected
                <input name="reason" required maxLength={200} className={FIELD} />
              </label>
              <ActionButton kind="sign" primary disabled={busy}>
                Save the correction
              </ActionButton>
            </form>
          ) : null}
          {mode === "withdraw" ? (
            <form className="grid gap-[var(--space-2)]" onSubmit={send(withdrawObservation)}>
              <label className={LABEL}>
                Why it is withdrawn
                <input name="reason" required maxLength={200} className={FIELD} placeholder="Wrong child" />
              </label>
              <Button type="submit" variant="outline" disabled={busy}>
                Withdraw it
              </Button>
            </form>
          ) : null}
          <SaidLine said={said} />
        </div>
      </Dialog>
    </>
  );
}
