"use client";

import { useActionState, useState } from "react";
import { askObjective, type Asked } from "@/app/(app)/setup/curriculum/ask-ai";
import { saveObjective } from "@/app/(app)/setup/curriculum/actions";

// Ask AI to change an objective (ADR 0254), above the hand edit form in the map's Edit objective column: the educator says what
// should change, reads the proposal next to the words as they stand, and either uses it (saved as a hand edit) or asks again.
type Lo = { code: string; title: string; unit: string; subjectCode: string | null };

// A number in the objective that the proposal drops or changes changes what the child must reach (live, 17 Dec: "within 100"
// became "up to 20" for "make it simpler"). It is said under the proposal, so nobody saves it without seeing it.
const numbers = (s: string): string[] => s.match(/\d+/g) ?? [];
export function numbersChanged(before: string, after: string): string[] {
  const now = numbers(after);
  return numbers(before).filter((n) => !now.includes(n));
}

export function ObjectiveAsk({ lo, back }: { lo: Lo; back: string }) {
  const [got, ask, asking] = useActionState<Asked, FormData>(askObjective, null);
  const [words, setWords] = useState(""); // kept after an answer, so "Ask again" can change the ask instead of retyping it
  return (
    <section className="b-cmap-ask" aria-label="Ask AI to change it" data-objective-ask>
      <h3>Ask AI to change it</h3>
      <form action={ask} className="b-form">
        <input type="hidden" name="code" value={lo.code} />
        <div className="b-field">
          <label htmlFor="oa-ask">What should change?</label>
          <textarea id="oa-ask" name="ask" rows={2} maxLength={500} required value={words} onChange={(e) => setWords(e.target.value)} placeholder="For example: make it simpler, and say they use counters" />
        </div>
        <div>
          <button type="submit" className="b-btn" data-press disabled={asking}>
            {asking ? "Asking…" : got && "title" in got ? "Ask again" : "Ask AI"}
          </button>
        </div>
      </form>
      {asking ? (
        <p className="b-cmap-why-ai" role="status">
          The AI is reading the objective. This can take up to a minute.
        </p>
      ) : null}
      {!asking && got && "error" in got ? (
        <p className="b-cmap-gap" data-state="wait" role="status">
          {got.error}
        </p>
      ) : null}
      {!asking && got && "title" in got ? (
        <div className="b-cmap-proposal" data-proposal role="status">
          <p className="b-cmap-was">
            <span>Now</span> {got.before || lo.title}
          </p>
          <p className="b-cmap-new">
            <span>AI suggests</span> {got.title}
          </p>
          {got.why ? <p className="b-cmap-why-ai">{got.why}</p> : null}
          {numbersChanged(got.before || lo.title, got.title).length ? (
            <p className="b-cmap-gap" data-state="wait" data-numbers-changed>
              Check this: it no longer says {numbersChanged(got.before || lo.title, got.title).join(", ")}, so it changes what the child must reach.
            </p>
          ) : null}
          <form action={saveObjective}>
            <input type="hidden" name="code" value={lo.code} />
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="title" value={got.title} />
            <input type="hidden" name="unit" value={lo.unit} />
            {lo.subjectCode ? <input type="hidden" name="subject" value={lo.subjectCode} /> : null}
            <button type="submit" className="b-btn b-btn-main" data-press data-use-proposal>
              Use these words
            </button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
