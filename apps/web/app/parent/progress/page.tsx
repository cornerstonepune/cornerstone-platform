import { Card } from "@/components/cards";
import { KindTile } from "@/components/kind-tile";
import { ParentFrame } from "@/components/parent-frame";
import { ParentMarks } from "@/components/parent-marks";
import { ShareBar } from "@/components/share-bar";
import { parentPage } from "@/lib/parent-session";
import { dayWords, monthName, schoolToday, tally } from "@/lib/parent-week";
import { KINDS } from "@/lib/maker";
import { hopedPercent, parentAssessmentNotes, parentChildren, parentDays, parentNotes, type LearningNote, type SignedNote } from "../data";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// The school hopes for a share of days in (config `attendance.hoped_share`; green at or above it, amber below, never red; Nimish 8 Dec: paid-bar style).
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
// A signed note's paper in the school's words ("Class assessment"), from its key (kind~class~week~set).
const paperWords = (key: string) => KINDS.find(([k]) => k === key.split("~")[0])?.[1] ?? "Assessment";
const HEADS = { where_now: "Where [child] is", effort_next: "Where the effort goes next", at_home: "One thing to try at home" } as const;

// SO-parent-console, /parent/progress (ADR 0192): how the shown child is doing, in two cards. Attendance: this month's days in of the days marked, late and away, a
// strip of the marks, and this school year's share. Learning: each assessment note an educator signed (ADR 0196; only with consent on record), then the
// notes the school approved and sent, or where they will show. No scores, no ranks, no red.
export default async function ParentProgressPage({ searchParams }: Props) {
  const q = await searchParams;
  const me = await parentPage();
  const kids = await parentChildren(me.id);
  const shown = kids.find((k) => k.child_id === q.child) ?? kids[0];
  const today = schoolToday();
  const hope = await hopedPercent();
  const [year, notes, signed] = shown
    ? await Promise.all([parentDays(me.id, shown.child_id, null, today), parentNotes(me.id, shown.child_id), parentAssessmentNotes(me.id, shown.child_id)])
    : [[], [] as LearningNote[], [] as SignedNote[]];
  const named = (t: string) => t.replaceAll("[child]", shown?.first_name ?? "your child");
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
            {signed.map((n) => (
              <article key={n.assessment_key} data-signed-note className="grid gap-[var(--space-2)] border-t border-[var(--line)] pt-[var(--space-3)] first:border-t-0 first:pt-0">
                <h3>
                  {paperWords(n.assessment_key)}, week of {dayWords(n.week)}
                </h3>
                {(Object.keys(HEADS) as (keyof typeof HEADS)[]).map((part) =>
                  n.words[part]?.length ? (
                    <section key={part} aria-label={named(HEADS[part])} className="grid gap-[var(--space-1)]">
                      <h4 className="text-[var(--ink-muted)]">{named(HEADS[part])}</h4>
                      <ul className="grid gap-[var(--space-1)]">
                        {n.words[part].map((w) => (
                          <li key={w}>{named(w)}</li>
                        ))}
                      </ul>
                    </section>
                  ) : null,
                )}
              </article>
            ))}
            {notes.length === 0 && signed.length === 0 ? (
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
