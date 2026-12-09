import Link from "@/components/link";
import { clock, dayWords, weekdayName } from "@/lib/parent-week";
import { subjectLook, type Looks } from "@/lib/subject-looks";
import type { WeekLesson } from "@/app/parent/data";

/** A parent's day of lessons (ADR 0192): the time, the subject's own colour as a swatch (the school's scheme, `lib/subject-looks.ts`; a fixed
 *  part of the day is quiet grey) and its plain words. `limit` shows the first few (Home's "Tomorrow"). Never the colour alone: the words are there. */
export function ParentLessons({ lessons, looks, limit, label }: { lessons: readonly WeekLesson[]; looks: Looks; limit?: number; label: string }) {
  return (
    <ul aria-label={label} className="grid">
      {lessons.slice(0, limit).map((l) => (
        <li
          key={`${l.on_date}-${l.starts_at}`}
          data-block="ParentLesson"
          data-subject={l.kind === "fixed" ? "fixed" : subjectLook(looks, l.subject)}
          className="grid grid-cols-[var(--space-7)_auto_1fr] items-center gap-[var(--space-3)] border-t border-[var(--line)] py-[var(--space-3)] first:border-t-0"
        >
          <span className="num font-semibold">{clock(l.starts_at)}</span>
          <i aria-hidden="true" className="h-[var(--space-5)] w-[var(--space-1)] rounded-[var(--radius-pill)] bg-[var(--s)]" />
          <span>{l.label}</span>
        </li>
      ))}
    </ul>
  );
}

/** Monday to Friday as chips, each a link to `?day=` (and the shown child); the chosen day is dark. */
export function DayChips({ days, shown, href }: { days: readonly string[]; shown: string; href: (day: string) => string }) {
  return (
    <ul aria-label="Days of the week" className="flex flex-wrap gap-[var(--space-2)]">
      {days.map((d) => (
        <li key={d}>
          <Link
            href={href(d)}
            aria-current={d === shown ? "date" : undefined}
            aria-label={`${weekdayName(d, "long")} ${dayWords(d)}`}
            className={`inline-flex min-h-[var(--tap)] items-center rounded-[var(--radius-pill)] px-[var(--space-4)] text-[length:var(--text-label)] font-semibold no-underline ${d === shown ? "bg-[var(--action)] text-[var(--action-ink)]" : "bg-[var(--action-soft)] text-[var(--action-soft-ink)]"}`}
          >
            {weekdayName(d)}
          </Link>
        </li>
      ))}
    </ul>
  );
}
