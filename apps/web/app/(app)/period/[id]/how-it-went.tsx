"use client";

// "How did it go?" on the lesson (ADR 0274): three big choices a teacher taps in a second on her phone (went well, mixed, didn't work),
// a box for a few words, which she can say instead of type, and Save. What she said shows as said, and she can change it. It reaches the
// curriculum team beside the lesson plan (Curriculum › How lessons went, and the activity's own page).
import { useState, useTransition } from "react";
import { ActionButton } from "@/components/ui/action";
import { SpeakWords } from "@/components/speak-words";
import { Icon } from "@/lib/icons";
import { WENT, type Went } from "@/lib/loop-words";
import { hearHowItWent, saveHowItWent } from "./actions";


export function HowItWent({ sessionId, saved }: { sessionId: string; saved: { went: Went; words: string | null; when: string } | null }) {
  const [went, setWent] = useState<Went | null>(saved?.went ?? null);
  const [words, setWords] = useState(saved?.words ?? "");
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      if (!went) return setSaid({ ok: false, text: "Choose how it went first." });
      const r = await saveHowItWent(sessionId, went, words);
      setSaid("done" in r ? { ok: true, text: r.done } : { ok: false, text: r.error });
    });
  return (
    <section className="card grid max-w-xl gap-[var(--space-2)]" aria-label="How did it go?" data-card data-how-it-went>
      <div className="flex flex-wrap items-baseline justify-between gap-[var(--space-2)]">
        <h2 className="text-[length:var(--text-title-small)] font-semibold">How did it go?</h2>
        {saved ? <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]" data-said-on>You said it {saved.when}</span> : null}
      </div>
      <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">One tap after the lesson. The curriculum team reads it beside the lesson plan.</p>
      <div role="radiogroup" aria-label="How it went" className="grid grid-cols-3 gap-[var(--space-1)]">
        {(Object.keys(WENT) as Went[]).map((k) => {
          const on = went === k;
          return (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setWent(k)}
              data-went={k}
              className={`flex min-h-[calc(var(--tap)*1.5)] flex-col items-center justify-center gap-[var(--space-0)] rounded-[var(--radius-control)] border px-[var(--space-1)] text-center font-semibold ${
                on ? `${WENT[k].on} text-[var(--ink)]` : "border-[var(--line-control)] bg-[var(--panel)] text-[var(--ink)]"
              }`}
            >
              <Icon name={WENT[k].icon} />
              {WENT[k].words}
            </button>
          );
        })}
      </div>
      <label className="grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]">
        What happened? (optional)
        <textarea
          value={words}
          onChange={(e) => setWords(e.target.value.slice(0, 1000))}
          rows={3}
          maxLength={1000}
          placeholder="For example: they loved the shop game, but the coins ran short."
          className="rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] p-[var(--space-2)] text-[length:var(--text-body)] text-[var(--ink)]"
          data-how-words
        />
      </label>
      <div className="flex flex-wrap items-center gap-[var(--space-2)]">
        <SpeakWords hear={hearHowItWent} onWords={(w) => setWords((old) => (old.trim() ? `${old.trim()} ${w}` : w).slice(0, 1000))} onSaid={(s) => setSaid(s ? { ok: false, text: s } : null)} />
        <ActionButton kind="check" primary type="button" onClick={save} disabled={pending} data-how-save>
          {pending ? "Saving…" : saved ? "Save the change" : "Save"}
        </ActionButton>
      </div>
      {said ? (
        <p role={said.ok ? "status" : "alert"} className={`m-0 ${said.ok ? "text-[var(--state-ok)]" : "text-[var(--state-late)]"}`} data-how-said>
          {said.text}
        </p>
      ) : null}
    </section>
  );
}
