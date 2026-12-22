import { StatusChip, type State } from "@/components/status-chip";
import type { NoteKind, Seen } from "@/lib/feedback-words";
import { Icon, type IconName } from "@/lib/icons";

/** Where a report stands, as a chip: the person who sent it and the founders read the same words. */
export const STANDS: Record<Seen, [State, string]> = {
  received: ["notYet", "received"],
  takenUp: ["waiting", "taken up"],
  done: ["done", "done"],
  notNow: ["notYet", "not now"],
};
export const Stands = ({ seen }: { seen: Seen }) => <StatusChip state={STANDS[seen][0]} words={STANDS[seen][1]} compact />;

export const KIND_ICON: Record<NoteKind, IconName> = { bug: "fix-this", change: "correct", feature: "idea", question: "help" };
export function KindMark({ kind, words }: { kind: NoteKind; words: string }) {
  return (
    <span className="inline-flex items-center gap-[var(--space-1)] whitespace-nowrap">
      <Icon name={KIND_ICON[kind]} size={18} />
      {words}
    </span>
  );
}
