import Link from "@/components/link";
import { EmptyState } from "@/components/empty-state";
import { StatusChip } from "@/components/status-chip";
import { SubjectDot } from "@/components/subject-tag";
import { ActionLink } from "@/components/ui/action";
import { Icon } from "@/lib/icons";
import { Card } from "@/components/cards";
import { subjectLook, type Looks } from "@/lib/subject-looks";
import { periodWords } from "@/lib/today-educator";
import type { MyLesson } from "@/lib/today-data";

// My day's lessons as a timeline (ADR 0239), under Today's now / due / class / jobs (ADR 0263): each lesson in period order opens its
// plan before and its record after. Phone first: one column, tap-sized; wide, side by side in time order.

const STATE = { done: { state: "done", words: "Taught" }, not_done: { state: "late", words: "Not taught" }, moved: { state: "moved", words: "Moved" } } as const;

/** The day's lessons as a timeline, in period order. `now`: the school's time when the day is today (marks the lesson running), else null. */
export function Timeline({
  lessons,
  open,
  openHref,
  looks,
  subjectOf,
  classOf,
  now,
  periods,
}: {
  lessons: readonly MyLesson[];
  open: string | null;
  openHref: (l: MyLesson) => string;
  looks: Looks;
  subjectOf: (l: MyLesson) => string;
  classOf: (l: MyLesson) => string;
  now: string | null;
  /** P-numbers by period id (ADR 0263: the school says P3, not 10:20); the clock time stays beside it */
  periods?: Map<string, number>;
}) {
  if (!lessons.length) return <EmptyState next={{ href: "/timetable", label: "Open the timetable" }}>No lesson is planned for this day.</EmptyState>;
  return (
    <div data-my-lessons>
      <ol className="b-tl" aria-label="Lessons" data-block="Timeline">
        {lessons.map((l) => {
          const end = l.ends_at ?? l.starts_at;
          const running = now !== null && l.starts_at <= now && now < end;
          const past = now !== null && end <= now;
          const st = l.state in STATE ? STATE[l.state as keyof typeof STATE] : null;
          const name = l.activity?.name ?? l.name;
          return (
            <li key={l.session_id} data-lesson={l.session_id} data-subject={subjectLook(looks, l.subject)} data-now={running ? "" : undefined} data-past={past && !running ? "" : undefined}>
              <span className="b-tl-t">
                {periods?.get(l.period_id) ? <b data-period-n="">{periodWords(periods.get(l.period_id), l.starts_at)}</b> : null}
                <span>{l.starts_at}</span>
                {l.ends_at ? <span className="b-tl-end">{l.ends_at}</span> : null}
                {running ? <span className="b-tl-now">Now</span> : null}
              </span>
              <Card compact className="b-tl-card">
                <span className="b-tl-sub">
                  <SubjectDot look={subjectLook(looks, l.subject)} words={subjectOf(l)} />
                  <span>{classOf(l)}</span>
                </span>
                <span className="b-tl-name">
                  <Link href={openHref(l)} scroll={false} data-lesson-open="" aria-expanded={l.session_id === open} aria-controls={l.session_id === open ? "detail-panel" : undefined}>
                    {name}
                  </Link>
                </span>
                <span className="b-tl-acts">
                  {st ? <StatusChip state={st.state} words={st.words} round /> : null}
                  <Link href={openHref(l)} scroll={false} className="b-tl-plan" data-lesson-plan="">
                    <Icon name="materials" size={16} />
                    Plan
                  </Link>
                  <ActionLink kind="check" small href={`/period/${l.session_id}`} data-lesson-page="">
                    {st?.state === "done" ? "Record" : "Record after"}
                  </ActionLink>
                </span>
              </Card>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
