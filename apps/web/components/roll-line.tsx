import Link from "@/components/link";
import { Fact } from "@/components/cue";
import { StatusChip } from "@/components/status-chip";
import type { FeeRoll, Roll } from "@/lib/roll";

const n = (k: number, one: string, many: string) => `${k.toLocaleString("en-IN")} ${k === 1 ? one : many}`;

// The school's roll in one quiet line of figures (ADR 0271, 0279): the same ones on Children, Families and Fees, so each page's own
// count reads as a part of one whole and never as a mismatch. A part that is nought is left out; what somebody must fix is a chip.
export function RollLine({ roll, fees, families = true }: { roll: Roll; fees?: FeeRoll; families?: boolean }) {
  return (
    <div data-roll="" className="flex flex-wrap items-center gap-x-[var(--space-3)] gap-y-[var(--space-1)]">
      <Fact icon="child">{n(roll.children, "child", "children")}</Fact>
      <Fact icon="parent">{families ? <Link href="/setup/families">{n(roll.families, "family", "families")}</Link> : n(roll.families, "family", "families")}</Fact>
      <Fact icon="class">{roll.inClass.toLocaleString("en-IN")} in a class</Fact>
      {roll.joining ? <Fact icon="next">{roll.joining} joining next year</Fact> : null}
      {roll.daycare ? <Fact icon="service-daycare">{roll.daycare} in daycare only</Fact> : null}
      {roll.noClass ? <StatusChip state="waiting" words={`${roll.noClass} with no class yet`} /> : null}
      {fees ? <Fact icon="money">Fees {fees.year}: {n(fees.children, "child", "children")}, {n(fees.families, "family", "families")}</Fact> : null}
      {fees?.noFee ? <StatusChip state="waiting" words={`${fees.noFee} in a class with no fee line`} /> : null}
    </div>
  );
}
