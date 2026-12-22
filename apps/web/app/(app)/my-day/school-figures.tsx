import { StatTiles, type Stat } from "@/components/stat-tile";
import type { IconName } from "@/lib/icons";

/** A leader's four school figures, each a count with its noun (Coordinator and founder Today, ADR 0263). */
export function SchoolFigures({
  inToday,
  lateAsks,
  lateNotes,
  notDone,
}: {
  inToday: { here: number; of: number } | null;
  lateAsks: number | null;
  lateNotes: number | null;
  notDone: number | null;
}) {
  // a figure that is nought or not recorded is left out: only what asks for something shows
  const count = (n: number | null, id: string, one: string, many: string, icon: IconName, tone: Stat["tone"], href?: string): Stat[] => (!n ? [] : [{ id, n, line: n === 1 ? one : many, icon, tone, href }]);
  const stats: Stat[] = [
    ...(inToday ? [{ id: "school-in", line: "children in today", n: inToday.here, value: `of ${inToday.of}`, icon: "register" as const, href: "/attendance" }] : []),
    ...count(lateAsks, "school-late", "parent question late", "parent questions late", "tickets", "act", "/children/parents"),
    ...count(lateNotes, "school-notes", "note left unconfirmed", "notes left unconfirmed", "note", "wait", "/notes"),
    ...count(notDone, "school-undone", "lesson not done last week", "lessons not done last week", "unplanned", "wait"),
  ];
  if (!stats.length) return null;
  return (
    <div data-school-figures="">
      <StatTiles label="The school today" stats={stats} />
    </div>
  );
}
