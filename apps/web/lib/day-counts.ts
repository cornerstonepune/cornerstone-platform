// The counts on My day's tabs (ADR 0330), worked out once for every page that draws the tabs (My day, Notes): what waits on the person
// with no filter on, and the notes waiting on their yes. A filter narrows the list under the tabs, never the tab's own count.
import type { Session } from "./auth";
import { waitingCards } from "./my-day";
import { schoolCounts, schoolVersion, todayBadge } from "./today-data";
import { waiting } from "./today-school";
import { myTasks } from "./today-waiting";

export type DayCounts = { waiting: number | undefined; notes: number };

export async function dayCounts(me: Session): Promise<DayCounts> {
  const [tasks, counts, notes] = await Promise.all([myTasks(me), schoolVersion(me).then((s) => (s ? schoolCounts(me) : null)), todayBadge(me)]);
  return { waiting: tasks ? waitingCards(tasks, counts?.ok ? waiting(counts.value) : [], () => null, () => "").length : undefined, notes };
}
