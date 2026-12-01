"use client";
import { useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Card } from "@/components/cards";
import { removeFromThisPaper } from "./actions";
import { Tag } from "./tag";

type Part = { id: string; skill: string; level: string };
const many = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The skills and levels that would be left with no question, the one losing most first. */
function emptied(parts: Part[], off: ReadonlySet<string>) {
  const by = new Map<string, { skill: string; level: string; n: number; left: number }>();
  for (const p of parts) {
    const at = by.get(`${p.skill}|${p.level}`) ?? { skill: p.skill, level: p.level, n: 0, left: 0 };
    by.set(`${p.skill}|${p.level}`, { ...at, n: at.n + 1, left: at.left + (off.has(p.id) ? 0 : 1) });
  }
  return [...by.values()].filter((g) => g.left === 0).sort((a, b) => b.n - a.n);
}

/** One bar over the paper's questions: how many are ticked, what stays and what it costs, said before the click (ADR 0131). The ticks are the
 *  page's own checkboxes; the engine checks the same again. */
export function RemoveForm({ parts, min, approved, hidden, children }: { parts: Part[]; min: number; approved: boolean; hidden: ReactNode; children: ReactNode }) {
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const n = off.size;
  const stay = parts.length - n;
  const below = stay < min;
  const gone = emptied(parts, off);
  return (
    <form
      action={removeFromThisPaper}
      onChange={(e) => setOff(new Set(new FormData(e.currentTarget).getAll("item_ids").map(String)))}
      className="grid grid-cols-[minmax(0,1fr)] gap-[var(--space-2)]"
    >
      {hidden}
      <Card tone="quiet" className="flex flex-wrap items-center justify-between gap-[var(--space-2)]" data-remove-bar="">
        <div aria-live="polite" className="min-w-0 flex-1 basis-80">
          {n === 0 ? (
            <p>Tick the questions to remove. Nothing is ticked.</p>
          ) : below ? (
            <p role="alert">
              <b>{n} ticked.</b> A paper keeps at least {many(min, "question")}: this would leave {stay}. Untick at least {min - stay} to remove the rest.
            </p>
          ) : (
            <>
              <p>
                <b>{n} ticked.</b> {many(stay, "question")} {stay === 1 ? "stays" : "stay"} (the fewest is {min}).
              </p>
              {gone.length ? (
                <p className="flex flex-wrap items-center gap-[var(--space-1)]">
                  Left with no question:
                  {gone.map((g) => (
                    <span key={`${g.skill}|${g.level}`} data-emptied="">
                      <Tag of="skill">{g.skill}</Tag> <Tag of="level">{g.level}</Tag>
                    </span>
                  ))}
                </p>
              ) : null}
              {approved ? <p>Its approval is withdrawn: it waits for approval again before it prints.</p> : null}
            </>
          )}
        </div>
        <Remove n={n} off={n === 0 || below} />
      </Card>
      {children}
    </form>
  );
}

function Remove({ n, off }: { n: number; off: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn max-[700px]:w-full" data-remove-question="" data-ux="action" disabled={off || pending} aria-busy={pending}>
      {pending ? "Removing…" : n ? `Remove ${many(n, "question")}` : "Remove questions"}
    </button>
  );
}
