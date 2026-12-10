"use client";

import { useId, useState, type ReactNode, type SyntheticEvent } from "react";
import { Icon } from "@/lib/icons";

// A tip (ADR 0213, P10): a school word explained where it is used, so a first-time educator or parent never has to ask. The ⓘ sits
// after the word; the words show on hover, keyboard focus or a tap (a tap focuses the button). One or two plain sentences, never a manual.
// Near a screen edge the words open towards the middle, so they are never cut off or push the page sideways (blocks.css data-edge).
const POP_REM = 18; // blocks.css .b-tip-pop max-width

export function Tip({ term, children }: { term: string; children: ReactNode }) {
  const id = useId();
  const [edge, setEdge] = useState<"start" | "end" | undefined>(undefined);
  const place = (e: SyntheticEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const half = (POP_REM * parseFloat(getComputedStyle(document.documentElement).fontSize)) / 2;
    const mid = r.left + r.width / 2;
    setEdge(mid + half > window.innerWidth ? "end" : mid - half < 0 ? "start" : undefined);
  };
  return (
    <button type="button" className="b-tip" data-tip data-block="Tip" data-edge={edge} aria-label={`What "${term}" means`} aria-describedby={id} onPointerEnter={place} onFocus={place}>
      <Icon name="tip" size={14} />
      <span role="tooltip" id={id} className="b-tip-pop">
        {children}
      </span>
    </button>
  );
}
