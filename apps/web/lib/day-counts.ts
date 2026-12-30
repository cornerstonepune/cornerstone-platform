// The counts on My day's tabs (ADR 0330), worked out once for every page that draws the tabs (My day, Notes): what waits on the person
// with no filter on, and the notes waiting on their yes. A filter narrows the list under the tabs, never the tab's own count.
import type { Session } from "./auth";
import { waitingCards } from "./my-day";
import { schoolCounts, schoolVersion, todayBadge } from "./today-data";
import { cache } from "react";
import { sql } from "./db";
import { school } from "./queries-coordinator";
import { requireRight } from "./rights";
import { paymentsWaiting, waiting } from "./today-school";
import { myTasks } from "./today-waiting";

export type DayCounts = { waiting: number | undefined; notes: number };

/** The payments parents have sent that the office has not checked, for a person who may check them (Fees' right); 0 for everyone else. */
export const paymentsToCheck = cache(async (): Promise<number> => {
  if (!(await requireRight("care"))) return 0;
  const [r] = await sql<{ n: number }[]>`select count(*)::int as n from pii.payment_claim where tenant_id = ${school()} and status = 'submitted'`;
  return r.n;
});

export async function dayCounts(me: Session): Promise<DayCounts> {
  const [tasks, counts, notes, pay] = await Promise.all([myTasks(me), schoolVersion(me).then((s) => (s ? schoolCounts(me) : null)), todayBadge(me), paymentsToCheck()]);
  return { waiting: tasks ? waitingCards(tasks, [...(counts?.ok ? waiting(counts.value) : []), ...paymentsWaiting(pay)], () => null, () => "").length : undefined, notes };
}
