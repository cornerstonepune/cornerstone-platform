import { Card } from "@/components/cards";
import { KindTile } from "@/components/kind-tile";
import { ParentFrame } from "@/components/parent-frame";
import { ParentMarks } from "@/components/parent-marks";
import { ShareBar } from "@/components/share-bar";
import { parentPage } from "@/lib/parent-session";
import { dayWords, monthName, tally } from "@/lib/parent-week";
import { hopedPercent, parentChildren, parentDays, parentNotes, type LearningNote } from "../data";
import { schoolToday } from "@/lib/school-clock";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// The school hopes for a share of days in (config `attendance.hoped_share`; green at or above it, amber below, never red; Nimish 8 Dec: paid-bar style).
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

// SO-parent-console, /parent/progress (ADR 0192): how the shown child is doing, in two cards. Attendance: this month's days in of the days marked, late and away, a
// strip of the marks, and this school year's share. Learning: the notes the school approved and sent, or where they will show. No scores, no ranks, no red.
export default async function ParentProgressPage({ searchParams }: Props) {
  const q = await searchParams;
  const me = await parentPage();
  const kids = await parentChildren(me.id);
  const shown = kids.find((k) => k.child_id === q.child) ?? kids[0];
  const today = await schoolToday();
  const hope = await hopedPercent();
  const [year, notes] = shown ? await Promise.all([parentDays(me.id, shown.child_id, null, today), parentNotes(me.id, shown.child_id)]) : [[], [] as LearningNote[]];
  const month = year.filter((d) => d.on_date.slice(0, 7) === today.slice(0, 7));
  const [m, y] = [tally(month), tally(year)];
  const words = [m.late ? `Late ${times(m.late)}` : "", m.away ? `Away ${times(m.away)}` : ""].filter(Boolean).join(" · ");

  return (
    <ParentFrame me={me} child={q.child}>
      <h1 className="text-[length:var(--text-title-page)] leading-tight">Progress</h1>
      {shown ? <p className="text-[var(--ink-muted)]">What {shown.first_name} is learning and how it is going.</p> : null}
      <div className="mt-[var(--space-4)] grid max-w-160 gap-[var(--space-3)]">
        <Card>
          <h2 className="flex items-center gap-[var(--space-2)] text-[length:var(--text-title-small)]">
            <KindTile kind="child" />
            Attendance · {monthName(today)}
          </h2>
          <section aria-label="Attendance" className="grid gap-[var(--space-3)]">
            {m.marked === 0 ? (
              <p className="text-[var(--ink-muted)]">No days marked yet this month.</p>
            ) : (
              <>
                <p>
                  <strong className="num text-[length:var(--text-title-page)]">
                    {m.in} of {m.marked}
                  </strong>{" "}
                  <span className="text-[var(--ink-muted)]">days</span>
                </p>
                {words ? <p className="text-[var(--ink-muted)]">{words}</p> : null}
                <ParentMarks days={month} />
              </>
            )}
            {y.percent !== null ? (
              <ShareBar share={y.percent} amber={y.percent < hope} label={`${y.percent}% of days in since ${dayWords(year[0].from_day)}`}>
                This year, {y.percent}% of days in
              </ShareBar>
            ) : null}
          </section>
        </Card>
        <Card>
          <h2 className="flex items-center gap-[var(--space-2)] text-[length:var(--text-title-small)]">
            <KindTile kind="note" />
            Learning
          </h2>
          <section aria-label="Learning" className="grid gap-[var(--space-3)]">
            {notes.length === 0 ? (
              <p className="text-[var(--ink-muted)]">Notes from your child&apos;s educator will show here.</p>
            ) : (
              notes.map((n) => (
                <article key={`${n.week}-${n.sent_at}`} className="grid gap-[var(--space-1)] border-t border-[var(--line)] pt-[var(--space-3)] first:border-t-0 first:pt-0">
                  <h3>Week of {dayWords(n.week)}</h3>
                  <ul className="grid gap-[var(--space-1)]">
                    {n.words.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </article>
              ))
            )}
          </section>
        </Card>
      </div>
    </ParentFrame>
  );
}
