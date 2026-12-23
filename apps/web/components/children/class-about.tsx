import { EntityLink } from "@/components/entity-link";
import { MoreAbout } from "@/components/more-about";
import { classEducators } from "@/lib/children-reads";
import { deadline } from "@/lib/deadline";

/** The rest of a class, on every view of its page (ADR 0292): its register, its timetable, its tests, a notice to its parents, who teaches it. */
export async function ClassAbout({ classId, section }: { classId: string; section: string }) {
  const educators = await deadline(classEducators(classId));
  return (
    <div className="flex flex-wrap items-center gap-x-[var(--space-3)]" data-class-about>
      <MoreAbout
        name={section}
        links={[
          { label: "Attendance", href: `/attendance?class=${classId}` },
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
    </div>
  );
}
