import Link from "@/components/link";
import { feeRollWords, rollWords, type FeeRoll, type Roll } from "@/lib/roll";

// The school's roll in one quiet line (ADR 0271): the same words on Children, Families and Fees, so each page's own count
// reads as a part of one whole and never as a mismatch.
export function RollLine({ roll, fees, families = true }: { roll: Roll; fees?: FeeRoll; families?: boolean }) {
  return (
    <p data-roll="" className="m-0 text-[var(--ink-muted)]">
      {rollWords(roll)}
      {fees ? ` ${feeRollWords(fees)}` : null}
      {families ? (
        <>
          {" "}
          <Link href="/setup/families" className="underline">
            Every family
          </Link>
        </>
      ) : null}
    </p>
  );
}
