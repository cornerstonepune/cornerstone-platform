import { useId, type ReactNode } from "react";
import { Icon } from "@/lib/icons";

// A tip (ADR 0213, P10): a school word explained where it is used, so a first-time educator or parent never has to ask. The ⓘ sits
// after the word; the words show on hover, keyboard focus or a tap (a tap focuses the button). One or two plain sentences, never a manual.
export function Tip({ term, children }: { term: string; children: ReactNode }) {
  const id = useId();
  return (
    <button type="button" className="b-tip" data-tip data-block="Tip" aria-label={`What "${term}" means`} aria-describedby={id}>
      <Icon name="tip" size={14} />
      <span role="tooltip" id={id} className="b-tip-pop">
        {children}
      </span>
    </button>
  );
}
