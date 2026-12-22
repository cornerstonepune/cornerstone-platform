import Link from "@/components/link";
import { MONTH, shiftMonth } from "./words";

/** The month a finance page shows, with the one before and after (none after `last`). */
export function MonthNav({ month, href, last }: { month: string; href: (m: string) => string; last?: string }) {
  return (
    <nav aria-label="Month" className="flex items-center gap-[var(--space-3)]">
      <Link href={href(shiftMonth(month, -1))}>Previous month</Link>
      <strong aria-current="page">{MONTH(month)}</strong>
      {last && month >= last ? null : <Link href={href(shiftMonth(month, 1))}>Next month</Link>}
    </nav>
  );
}
