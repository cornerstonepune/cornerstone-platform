import Link from "@/components/link";
import { EmptyState } from "@/components/empty-state";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { SubjectDot } from "@/components/subject-tag";
import { ActionLink } from "@/components/ui/action";
import { Icon } from "@/lib/icons";
import { Card } from "@/components/cards";
import type { CheckIn } from "@/lib/checkin";
import type { ClassRegister } from "@/lib/day-flow";
import { subjectLook, type Looks } from "@/lib/subject-looks";
import { dueWords, levelState, type Ticket } from "@/lib/tickets";
import { classWords as ticketClass } from "@/lib/ticket-words";
import type { MyLesson } from "@/lib/today-data";
import { CheckInButton } from "./checkin";

// My day as the day runs (ADR 0239; Nimish, 16 Dec 2026: "this page should essentially operate exactly as the day would go"). Under the
// title a strip of the day's steps, each a link to its part and green once done; then the parts in the order of a teacher's morning:
// check in, the day's lessons as a timeline (each opens its plan before and its record after), the register of her classes with what
// parents said, the parents waiting on her, and the assessments for what she is teaching. Phone first: one column, tap-sized.

export type Step = { id: string; label: string; done: boolean };

export function FlowStrip({ steps }: { steps: Step[] }) {
  const now = steps.findIndex((s) => !s.done);
  return (
    <nav aria-label="Your day, step by step" data-day-flow>
      <ol className="b-flow">
        {steps.map((s, i) => (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              data-step={s.done ? "done" : i === now ? "now" : "todo"}
            >
              {s.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export const StepTitle = ({
  n,
  words,
  done,
}: {
  n: number;
  words: string;
  done?: boolean;
}) => (
  <>
    <span
      className="b-step-n"
      data-done={done ? "" : undefined}
      aria-hidden="true"
    >
      {done ? <Icon name="confirm" size={14} /> : n}
    </span>
    {words}
  </>
);

const hhmm = (d: Date, zone: string) =>
  d.toLocaleTimeString("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

export function CheckInStep({
  n,
  check,
  zone,
  mayNameWifi,
  firstName,
}: {
  n: number;
  check: CheckIn;
  zone: string;
  mayNameWifi: boolean;
  firstName: string;
}) {
  const done = !!check.at;
  return (
    <Section
      id="step-checkin"
      label="Check in"
      title={<StepTitle n={n} words="Check in" done={done} />}
    >
      <Card className="b-step" data-step-part="checkin">
        {done ? (
          <p className="b-flow-done" data-checked-in="">
            <Icon name="done" size={18} />
            {`Checked in at ${hhmm(new Date(check.at!), zone)}${check.how === "wifi" ? " on the school Wi-Fi" : ""}`}
          </p>
        ) : (
          <CheckInButton
            atSchool={check.atSchool}
            mayNameWifi={mayNameWifi}
            firstName={firstName}
          />
        )}
      </Card>
    </Section>
  );
}

const STATE = {
  done: { state: "done", words: "Taught" },
  not_done: { state: "late", words: "Not taught" },
  moved: { state: "moved", words: "Moved" },
} as const;

/** The day's lessons as a timeline, in period order. `now`: the school's time when the day is today (marks the lesson running), else null. */
export function Timeline({
  lessons,
  open,
  openHref,
  looks,
  subjectOf,
  classOf,
  now,
}: {
  lessons: readonly MyLesson[];
  open: string | null;
  openHref: (l: MyLesson) => string;
  looks: Looks;
  subjectOf: (l: MyLesson) => string;
  classOf: (l: MyLesson) => string;
  now: string | null;
}) {
  if (!lessons.length)
    return (
      <EmptyState next={{ href: "/timetable", label: "Open the timetable" }}>
        No lesson is planned for this day.
      </EmptyState>
    );
  return (
    <div data-my-lessons>
      <ol className="b-tl" aria-label="Lessons" data-block="Timeline">
        {lessons.map((l) => {
          const end = l.ends_at ?? l.starts_at;
          const running = now !== null && l.starts_at <= now && now < end;
          const past = now !== null && end <= now;
          const st =
            l.state in STATE ? STATE[l.state as keyof typeof STATE] : null;
          const name = l.activity?.name ?? l.name;
          return (
            <li
              key={l.session_id}
              data-lesson={l.session_id}
              data-subject={subjectLook(looks, l.subject)}
              data-now={running ? "" : undefined}
              data-past={past && !running ? "" : undefined}
            >
              <span className="b-tl-t">
                <span>{l.starts_at}</span>
                {l.ends_at ? (
                  <span className="b-tl-end">{l.ends_at}</span>
                ) : null}
                {running ? <span className="b-tl-now">Now</span> : null}
              </span>
              <Card compact className="b-tl-card">
                <span className="b-tl-sub">
                  <SubjectDot
                    look={subjectLook(looks, l.subject)}
                    words={subjectOf(l)}
                  />
                  <span>{classOf(l)}</span>
                </span>
                <span className="b-tl-name">
                  <Link
                    href={openHref(l)}
                    scroll={false}
                    data-lesson-open=""
                    aria-expanded={l.session_id === open}
                    aria-controls={
                      l.session_id === open ? "detail-panel" : undefined
                    }
                  >
                    {name}
                  </Link>
                </span>
                <span className="b-tl-acts">
                  {st ? (
                    <StatusChip state={st.state} words={st.words} round />
                  ) : null}
                  <Link
                    href={openHref(l)}
                    scroll={false}
                    className="b-tl-plan"
                    data-lesson-plan=""
                  >
                    <Icon name="materials" size={16} />
                    Plan
                  </Link>
                  <ActionLink
                    kind="check"
                    small
                    href={`/period/${l.session_id}`}
                    data-lesson-page=""
                  >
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

export function AttendanceStep({
  n,
  registers,
}: {
  n: number;
  registers: ClassRegister[] | null;
}) {
  const done = !!registers?.length && registers.every((r) => r.open === 0);
  return (
    <Section
      id="step-register"
      label="Attendance"
      title={<StepTitle n={n} words="Attendance" done={done} />}
      why="Parents' absence notices are marked for you."
    >
      <div
        className="b-step grid gap-[var(--space-3)]"
        data-step-part="register"
      >
        {registers === null ? (
          <p className="b-muted">The register could not be read just now.</p>
        ) : null}
        {registers && !registers.length ? (
          <p className="b-muted">
            You have no class of your own today. The whole school is on
            Attendance.
          </p>
        ) : null}
        {registers?.map((r) => (
          <Card key={r.id} data-register-class={r.id}>
            <p
              className="b-flow-row"
              style={{ justifyContent: "space-between", margin: 0 }}
            >
              <b>{r.name}</b>
              <span className="b-muted tabular-nums">
                {r.open
                  ? `${r.total - r.open} of ${r.total} marked`
                  : `All ${r.total} marked`}
              </span>
            </p>
            <div className="b-counts">
              <StatusChip state="done" words={`${r.here} here`} round />
              {r.late ? (
                <StatusChip state="late" words={`${r.late} late`} round />
              ) : null}
              {r.away ? (
                <StatusChip state="absent" words={`${r.away} away`} round />
              ) : null}
            </div>
            {r.told.length ? (
              <>
                <p className="b-flow-line">
                  <b>Parents told us</b>
                </p>
                <ul className="b-told" data-told="">
                  {r.told.map((t, i) => (
                    <li key={`${t.child}-${i}`}>
                      <Icon name="tickets" size={18} />
                      <span>
                        <b>{`${t.child || "A child"} · away today`}</b>
                        {t.words ? <p>{t.words}</p> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            <ActionLink
              kind="take"
              primary={r.open > 0}
              href={`/attendance?class=${r.id}`}
              data-take-register={r.id}
            >
              {r.open
                ? r.open === r.total
                  ? "Take attendance"
                  : "Finish attendance"
                : "Change a mark"}
            </ActionLink>
          </Card>
        ))}
      </div>
    </Section>
  );
}

export function ParentsStep({
  n,
  tickets,
  now,
}: {
  n: number;
  tickets: Ticket[] | null;
  now: number;
}) {
  const shown = tickets?.slice(0, 6) ?? [];
  return (
    <Section
      id="step-parents"
      label="Parents waiting on you"
      title={
        <StepTitle
          n={n}
          words="Parents waiting on you"
          done={tickets !== null && tickets.length === 0}
        />
      }
      count={tickets?.length}
      aside={<Link href="/children/parents">All tickets</Link>}
    >
      <Card className="b-step" data-step-part="parents">
        {tickets === null ? (
          <p className="b-muted">Tickets could not be read just now.</p>
        ) : null}
        {tickets && !tickets.length ? (
          <p className="b-flow-done">No parent is waiting on you.</p>
        ) : null}
        {shown.length ? (
          <ul className="b-rows">
            {shown.map((t) => {
              const due = dueWords(t, now);
              return (
                <li key={t.id} data-day-ticket={t.id}>
                  <StatusChip
                    state={levelState(t.level)}
                    words={t.level_label}
                    compact
                  />
                  <span className="b-row-main">
                    <Link href={`/children/parents?t=${t.id}`}>
                      <b>{t.type_label ?? "A parent's message"}</b>
                    </Link>
                    <span>{`${ticketClass(t.class_label)}${t.source === "form" ? " · sent as a form" : ""}`}</span>
                  </span>
                  <span
                    className="b-row-due"
                    data-late={due.late ? "" : undefined}
                  >
                    {due.words}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </Card>
    </Section>
  );
}

/** One line per class and subject she teaches today: maths opens the class's home assessments for the week (real: made per child
 *  from their own map); a subject whose question bank is not built yet says so and offers nothing. */
export function AssessStep({
  n,
  lines,
}: {
  n: number;
  lines: {
    key: string;
    subject: string;
    look: ReturnType<typeof subjectLook>;
    klass: string;
    topic: string;
    href: string | null;
  }[];
}) {
  // only what can be made today gets a row; subjects with no question bank yet are named once, on one quiet line (17 Dec audit: 16 rows
  // of "nothing to make yet" buried the one Make button)
  const ready = lines.filter((a) => a.href);
  const notYet = [
    ...new Set(lines.filter((a) => !a.href).map((a) => a.subject)),
  ];
  return (
    <Section
      id="step-assess"
      label="Assess what you taught"
      title={<StepTitle n={n} words="Assess what you taught" />}
      why="Home assessments are made per child from what they need next."
    >
      <Card className="b-step" data-step-part="assess">
        {!lines.length ? (
          <p className="b-muted">Nothing taught today to assess.</p>
        ) : null}
        {ready.length ? (
          <ul className="b-rows">
            {ready.map((a) => (
              <li key={a.key} data-assess-line={a.key}>
                <Icon name="assessment" size={20} />
                <span className="b-row-main" data-subject={a.look}>
                  <b>{a.topic}</b>
                  <span>
                    <SubjectDot look={a.look} words={a.subject} />
                    {` · ${a.klass}`}
                  </span>
                  {a.href ? null : (
                    <span className="b-row-note">
                      Question bank coming: nothing to make yet
                    </span>
                  )}
                </span>
                {a.href ? (
                  <ActionLink kind="make" small href={a.href}>
                    Make
                  </ActionLink>
                ) : (
                  <span />
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {notYet.length ? (
          <p className="b-muted" data-assess-later>
            No question bank yet for {notYet.join(", ")}.
          </p>
        ) : null}
      </Card>
    </Section>
  );
}
