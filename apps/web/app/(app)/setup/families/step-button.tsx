import { ActionAnchor, ActionLink } from "@/components/ui/action";
import type { NextStep } from "./waits";

/** A row's one next step (ADR 0336), on every list that leads to a family: a parent's WhatsApp with the words written, which the office sends there, or the family's own
 *  page. `who`: whose it is, for a screen reader. */
export function StepButton({ go, who }: { go: NextStep; who: string }) {
  const words = `${go.say}, ${who}`;
  return go.chat
    ? <ActionAnchor kind={go.act} icon="whatsapp" small href={go.href} target="_blank" rel="noopener" aria-label={words}>{go.say}</ActionAnchor>
    : <ActionLink kind={go.act} small href={go.href} aria-label={words}>{go.say}</ActionLink>;
}
