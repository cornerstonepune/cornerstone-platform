"use client";

// Tick a 1:1 action done, or open it again (ADR 0275): its owner, who held the 1:1, or a coordinator, head or founder.
import { useState, useTransition } from "react";
import { tickAction } from "./actions";

export function Tick({ task, done, title }: { task: string; done: boolean; title: string }) {
  const [on, setOn] = useState(done);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, go] = useTransition();
  return (
    <span className="inline-flex items-center gap-[var(--space-1)]">
      <input
        type="checkbox"
        checked={on}
        disabled={busy}
        aria-label={`Done: ${title}`}
        className="size-[var(--space-3)]"
        data-tick={task}
        onChange={() =>
          go(async () => {
            const r = await tickAction(task, !on);
            if (r.ok) setOn(!on);
            else setSaid(r.said);
          })
        }
      />
      {said ? <span role="alert" className="text-[length:var(--text-label)] text-[var(--state-late)]">{said}</span> : null}
    </span>
  );
}
