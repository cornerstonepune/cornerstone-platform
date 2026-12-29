import type { ReactNode } from "react";
import { EntityLink } from "@/components/entity-link";
import type { View } from "@/components/kanban-board";
import Link from "@/components/link";
import { MoreAbout } from "@/components/more-about";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { classEducators } from "@/lib/children-reads";
import { deadline } from "@/lib/deadline";
import { mayOpen } from "@/lib/rights";

/** The ways to look at one class (ADR 0320): its children first, then the same children against skills. */
export const classViews = (classId: string): View[] => [
  { key: "list", label: "Children", icon: "child", href: `/children/${classId}` },
  { key: "picture", label: "By skill", icon: "board", href: `/children/${classId}?view=picture` },
  { key: "topic", label: "By topic", icon: "table", href: `/children/${classId}?view=topic` },
  { key: "matrix", label: "Matrix", icon: "table", href: `/children/${classId}?view=matrix` },
];

/** The one line under a class's name, the same on every view of its page (ADR 0292, 0320): the views themselves (`toggle`), its timetable, its
 *  tests, a notice to its parents, who teaches it, and the two things an educator comes to do, each drawn only for a person who may open it. */
export async function ClassAbout({ classId, section, toggle }: { classId: string; section: string; toggle: ReactNode }) {
  const [educators, note, take] = await Promise.all([deadline(classEducators(classId)), mayOpen("/new/note"), mayOpen("/attendance")]);
  return (
    <div className="flex w-full flex-wrap items-center gap-x-[var(--space-3)] gap-y-[var(--space-1)]" data-class-about>
      {toggle}
      <MoreAbout
        name={section}
        links={[
          { label: "Timetable", href: `/timetable?class=${classId}` },
          { label: "Tests", href: `/children/assessments?class=${encodeURIComponent(section)}` },
          { label: "Message the parents", href: `/notices?class=${classId}` },
        ]}
      />
      {educators.map((e) => (
        <span key={e.id} className="inline-flex min-h-[var(--tap)] items-center text-[length:var(--text-label)]">
          <EntityLink kind="staff" id={e.id}>{`${e.name}, ${e.role.toLowerCase()}`}</EntityLink>
        </span>
      ))}
      <span className="ml-auto inline-flex flex-wrap gap-[var(--space-2)] max-md:ml-0">
        {note ? <ActionLink kind="make" icon="note" href={`/new/note?class=${classId}`}>Write a note</ActionLink> : null}
        {take ? <ActionLink kind="take" primary href={`/attendance?class=${classId}`}>Take attendance</ActionLink> : null}
      </span>
    </div>
  );
}

/** Answers of this class waiting for a person to judge, as the way to them; nothing when none wait. */
export function AnswersWaiting({ n, section }: { n: number; section: string }) {
  if (!n) return null;
  return (
    <Link href={`/children/assessments?status=check&class=${encodeURIComponent(section)}`} className="inline-flex min-h-[var(--tap)] items-center no-underline" data-class-counts={section}>
      <StatusChip state="toCheck" words={`${n} ${n === 1 ? "answer" : "answers"} waiting`} />
    </Link>
  );
}
