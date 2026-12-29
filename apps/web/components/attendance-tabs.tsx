import Link from "@/components/link";
import { namesMayShow } from "@/lib/queries-coordinator";
import { myRights } from "@/lib/rights";

const TABS = [
  ["today", "Today's register", "/attendance"],
  ["overview", "Overview", "/attendance?tab=overview"],
  ["children", "Children", "/attendance?tab=children"],
  ["staff", "Staff leave and cover", "/staff/leave"],
] as const;
export type AttendanceTab = (typeof TABS)[number][0];

/** The tabs of Attendance (ADR 0190): the children's register and its two summaries, and, for whoever keeps the staff records, who of the staff is away and
 *  who covers (ADR 0321). On the leave page anyone else sees none: it is their own leave, from their own menu. */
export async function AttendanceTabs({ on }: { on: AttendanceTab }) {
  const [office, rights] = await Promise.all([namesMayShow(), myRights()]);
  const staff = office && ["leave", "families", "register"].every((r) => rights.includes(r));
  if (on === "staff" && !staff) return null;
  return (
    <nav aria-label="Attendance tabs" data-at-tab="" className="b-tabs">
      {TABS.filter(([t]) => t !== "staff" || staff).map(([t, label, href]) => (
        <Link key={t} href={href} className="b-tab" aria-current={t === on ? "page" : undefined} data-tab={t}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
