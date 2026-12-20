import { requireStaff } from "@/lib/auth";
import { AppFrame } from "@/components/app-frame";
import { deadline } from "@/lib/deadline";
import { todayBadge } from "@/lib/today-data";
import { myWaiting } from "@/lib/tickets";
import { NO_WAITING } from "@/lib/ticket-words";
import { workBadge } from "@/lib/work-reach";
import { NO_BADGE } from "@/lib/work-reach-words";

export const dynamic = "force-dynamic";

// Every route in this group is behind the staff gate. Actions check again on their own. The menu carries, on every page, the one
// count on the site: the badge on the Today door, the strip's do-now plus this-week (lib/today-data.ts `todayBadge`).
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const me = await requireStaff();
  // started, not waited for: the page streams at once and the badge arrives when the count does (a count that fails or runs past
  // its deadline shows none, as before)
  const waiting = deadline(todayBadge(me)).catch(() => 0);
  // what waits on the person in Parents' tickets (ADR 0236): the Parents line, the Tickets tab and the bell; nothing for a person
  // without the tickets right (the door gives them no rows)
  const tickets = deadline(myWaiting()).catch(() => NO_WAITING);
  // what waits on the person in Work (ADR 0262): the menu's Work line and the app icon; one indexed read, none without Work
  const work = deadline(workBadge()).catch(() => NO_BADGE);
  return (
    <AppFrame me={me} waiting={waiting} tickets={tickets} work={work}>
      {children}
    </AppFrame>
  );
}
