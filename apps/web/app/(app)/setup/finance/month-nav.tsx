import Link from "@/components/link";
import { MONTH, shiftMonth } from "./words";

/** The month a finance page shows, with the one before and after. */
export function MonthNav({ month, href }: { month: string; href: (m: string) => string }) {
  return (
    <nav aria-label="Month" className="flex items-center gap-[var(--space-3)]">
      <Link href={href(shiftMonth(month, -1))}>Previous month</Link>
      <strong aria-current="page">{MONTH(month)}</strong>
      <Link href={href(shiftMonth(month, 1))}>Next month</Link>
    </nav>
  );
}
