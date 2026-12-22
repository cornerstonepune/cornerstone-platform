import Link from "@/components/link";
import { EmptyState } from "@/components/empty-state";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { Icon } from "@/lib/icons";
import { Card } from "@/components/cards";
import { subjectLook, type Looks } from "@/lib/subject-looks";
import { periodWords } from "@/lib/today-educator";
import type { MyLesson } from "@/lib/today-data";

// My day's lessons as a timeline (ADR 0239), under Today's now / due / class / jobs (ADR 0263): each lesson in period order opens its
// plan before and its record after. Phone first: one column, tap-sized; wide, side by side in time order.

/** More classes than this and the day is drawn a line per class. */
const MOST_CLASSES = 3;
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
  // a leader's day holds every class: one line per class, its lessons across it, not forty cards down the page
  const classes = [...new Set(lessons.map(classOf))];
  if (classes.length > MOST_CLASSES)
    return (
      <div data-my-lessons className="b-dayboard" data-block="DayBoard">
        {classes.map((k) => (
          <section key={k} aria-label={k}>
            <h3>{k}</h3>
            <ol className="b-lessons" aria-label={`Lessons of ${k}`}>
              {lessons
                .filter((l) => classOf(l) === k)
                .map((l) => {
                  const look = subjectLook(looks, l.subject);
                  const running = now !== null && l.starts_at <= now && now < (l.ends_at ?? l.starts_at);
                  return (
                    <li key={l.session_id} data-lesson={l.session_id} data-subject={look} data-now={running ? "" : undefined}>
                      <Link href={openHref(l)} scroll={false} data-lesson-open="" aria-expanded={l.session_id === open} aria-label={`${subjectOf(l)}, ${l.activity?.name ?? l.name}, ${l.starts_at}${running ? ", now" : ""}`} title={l.activity?.name ?? undefined}>
                        <Icon name={look} size={18} />
                        <b data-period-n={periods?.get(l.period_id) ? "" : undefined}>{periodWords(periods?.get(l.period_id), l.starts_at)}</b>
                        <span>{subjectOf(l)}</span>
                      </Link>
                    </li>
                  );
                })}
            </ol>
          </section>
        ))}
      </div>
    );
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
                <span className="b-subjtile" title={subjectOf(l)} aria-hidden="true">
                  <Icon name={subjectLook(looks, l.subject)} size={20} />
                </span>
                <span className="b-tl-b">
                  <span className="b-tl-name">
                    <Link href={openHref(l)} scroll={false} data-lesson-open="" aria-expanded={l.session_id === open} aria-controls={l.session_id === open ? "detail-panel" : undefined}>
                      {name}
                    </Link>
                  </span>
                  <span className="b-tl-sub">
                    <span>{subjectOf(l)}</span>
                    <span>{classOf(l)}</span>
                    {st ? <StatusChip state={st.state} words={st.words} compact /> : null}
                  </span>
                </span>
                <span className="b-tl-acts">
                  <ActionLink kind="check" icon="materials" small href={openHref(l)} scroll={false} data-lesson-plan="">
                    Plan
                  </ActionLink>
                  <ActionLink kind="check" icon="correct" small href={`/period/${l.session_id}`} data-lesson-page="">
                    Record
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
