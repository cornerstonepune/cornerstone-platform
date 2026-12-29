import { schoolToday } from "@/lib/school-clock";
import { PeriodBar } from "./period-bar";
import { periodOf } from "./period";

/** The month a finance page shows: this month, the last one, or any other (none after `last`), chosen on the same bar as every money page, with what the page does at its end (ADR 0322). */
export async function MonthNav({ month, href, last, children }: { month: string; href: (m: string) => string; last?: string; children?: React.ReactNode }) {
  const now = (await schoolToday()).slice(0, 7);
  return <PeriodBar p={periodOf(month, "month", now)} now={now} spans="month" ahead={last ? 0 : 6} href={({ month: m }) => href(m ?? month)}>{children}</PeriodBar>;
}
