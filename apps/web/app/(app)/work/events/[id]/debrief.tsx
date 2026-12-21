"use client";

// The event's debrief (ADR 0274): three questions, each a box anyone on the event fills (or says into the phone) and adds as a line. The
// lines show under each question on the page, and come back at the top of the plan when the same event is made again.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ActionButton } from "@/components/ui/action";
import { SpeakWords } from "@/components/speak-words";
import { LEARNING, type LearningKind } from "@/lib/loop-words";
import { addLearning, hearLearning } from "../../events-actions";

export function AddLearning({ event, kind }: { event: string; kind: LearningKind }) {
  const router = useRouter();
  const [words, setWords] = useState("");
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const add = () =>
    start(async () => {
      const r = await addLearning(event, kind, words);
      setSaid({ ok: r.ok, text: r.said });
      if (r.ok) {
        setWords("");
        router.refresh();
      }
    });
  return (
    <div className="grid gap-[var(--space-1)]" data-add-learning={kind}>
      <label className="grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]">
        {LEARNING[kind].ask}
        <textarea
          value={words}
          onChange={(e) => setWords(e.target.value.slice(0, 1000))}
          rows={2}
          maxLength={1000}
          placeholder={LEARNING[kind].hint}
          className="rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] p-[var(--space-2)] text-[length:var(--text-body)] text-[var(--ink)]"
        />
      </label>
      <div className="flex flex-wrap items-center gap-[var(--space-2)]">
        <SpeakWords hear={hearLearning} label="Say it" onWords={(w) => setWords((old) => (old.trim() ? `${old.trim()} ${w}` : w).slice(0, 1000))} onSaid={(s) => setSaid(s ? { ok: false, text: s } : null)} />
        <ActionButton kind="make" type="button" onClick={add} disabled={pending || !words.trim()}>
          {pending ? "Adding…" : "Add"}
        </ActionButton>
      </div>
      {said ? (
        <p role={said.ok ? "status" : "alert"} className={`m-0 text-[length:var(--text-label)] ${said.ok ? "text-[var(--state-ok)]" : "text-[var(--state-late)]"}`}>
          {said.text}
        </p>
      ) : null}
    </div>
  );
}
