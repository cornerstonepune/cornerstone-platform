import Link from "@/components/link";
import { clock, dayWords, weekdayName } from "@/lib/parent-week";
import { Icon } from "@/lib/icons";
import { subjectLook, type Looks } from "@/lib/subject-looks";
import type { WeekLesson } from "@/app/parent/data";

/** A parent's day of lessons (ADR 0192): the time, the subject's own drawing on its own colour (the school's scheme,
 *  `lib/subject-looks.ts`; a fixed part of the day is a cup on quiet grey) and its plain words. `limit` shows the first few (Home's "Tomorrow"). Never the colour alone: the words are there. */
export function ParentLessons({ lessons, looks, limit, label }: { lessons: readonly WeekLesson[]; looks: Looks; limit?: number; label: string }) {
  return (
    <ul aria-label={label} className="grid">
      {lessons.slice(0, limit).map((l) => {
        const look = l.kind === "fixed" ? "fixed" : subjectLook(looks, l.subject);
        return (
        <li
          key={`${l.on_date}-${l.starts_at}`}
          data-block="ParentLesson"
          data-subject={look}
          className="grid grid-cols-[var(--space-7)_auto_1fr] items-center gap-[var(--space-3)] border-t border-[var(--line)] py-[var(--space-2)] first:border-t-0"
        >
          <span className="num font-semibold">{clock(l.starts_at)}</span>
          <span aria-hidden="true" className="b-lessontile">
            <Icon name={look === "fixed" ? "break" : look} />
          </span>
          <span className={look === "fixed" ? "text-[var(--ink-muted)]" : "font-semibold"}>{l.label}</span>
        </li>
        );
      })}
    </ul>
  );
}

/** Monday to Friday as one segmented toggle (ADR 0213), each a link to `?day=` (and the shown child); the chosen day is dark. */
export function DayChips({ days, shown, href }: { days: readonly string[]; shown: string; href: (day: string) => string }) {
  return (
    <ul aria-label="Days of the week" className="grid grid-cols-5 overflow-hidden rounded-[var(--radius-control)] border border-[var(--line-control)]">
      {days.map((d) => (
        <li key={d} className="border-l border-[var(--line-control)] first:border-l-0">
          <Link
            href={href(d)}
            aria-current={d === shown ? "date" : undefined}
            aria-label={`${weekdayName(d, "long")} ${dayWords(d)}`}
            className={`flex min-h-[var(--tap)] items-center justify-center text-[length:var(--text-secondary)] font-semibold no-underline ${d === shown ? "bg-[var(--ink)] text-[var(--ground)]" : "bg-[var(--ground)] text-[var(--ink)] hover:bg-[var(--surface)]"}`}
          >
            {weekdayName(d)}
          </Link>
        </li>
      ))}
    </ul>
  );
}
