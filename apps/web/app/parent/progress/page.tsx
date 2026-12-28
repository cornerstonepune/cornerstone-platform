import { Fact } from "@/components/cue";
import { Icon, type IconName } from "@/lib/icons";
import { ParentGo, ParentGos } from "@/components/parent-go";
import { ParentCard, ParentFrame, ParentHead } from "@/components/parent-frame";
import { ParentMarks } from "@/components/parent-marks";
import { ShareBar } from "@/components/share-bar";
import { partOn } from "@/lib/parent-pages";
import { parentPage } from "@/lib/parent-session";
import { dayWords, monthName, tally } from "@/lib/parent-week";
import { HEADS, PARTS, type Part } from "@/lib/assessment-note";
import { KINDS } from "@/lib/maker";
import { hopedPercent, parentAssessmentNotes, parentChildren, parentDays, parentNotes, type LearningNote, type SignedNote } from "../data";
import { schoolToday } from "@/lib/school-clock";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// The school hopes for a share of days in (config `attendance.hoped_share`; green at or above it, amber below, never red; Nimish 8 Dec: paid-bar style).
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
// A signed note's paper in the school's words ("Class assessment"), from its key (kind~class~week~set).
const paperWords = (key: string) => KINDS.find(([k]) => k === key.split("~")[0])?.[1] ?? "Assessment";

/** Each part of a signed note as a coloured note: where the child is (green), where the effort goes (amber), and home (quiet). Never red. */
const PART_LOOK: Record<Part, { icon: IconName; tone: "ok" | "wait" | "quiet" }> = {
  where_now: { icon: "worked", tone: "ok" },
  effort_next: { icon: "idea", tone: "wait" },
  at_home: { icon: "parent", tone: "quiet" },
};

// SO-parent-console, /parent/progress (ADR 0192; one kit, ADR 0213 B4): how the shown child is doing, in two boxes side by side on a computer. Attendance: this month's days in of the days marked, late and away, a
// strip of the marks, and this school year's share. Learning: each assessment note an educator signed (ADR 0196; only with consent on record), then the
// notes the school approved and sent, or where they will show. No scores, no ranks, no red.
export default async function ParentProgressPage({ searchParams }: Props) {
  const q = await searchParams;
  const me = await parentPage();
  await partOn("progress");
  const kids = await parentChildren(me.id);
  const shown = kids.find((k) => k.child_id === q.child) ?? kids[0];
  const today = await schoolToday();
  const hope = await hopedPercent();
  const [year, notes, signed] = shown
    ? await Promise.all([parentDays(me.id, shown.child_id, null, today), parentNotes(me.id, shown.child_id), parentAssessmentNotes(me.id, shown.child_id)])
    : [[], [] as LearningNote[], [] as SignedNote[]];
  const name = shown?.first_name ?? "your child";
  const named = (t: string) => t.replaceAll("[child]", name);
  const heads = HEADS(name);
  const month = year.filter((d) => d.on_date.slice(0, 7) === today.slice(0, 7));
  const [m, y] = [tally(month), tally(year)];

  return (
    <ParentFrame me={me} child={q.child} trail={[["Progress"]]}>
      <ParentHead title="Progress" cue="notes" line={shown ? `${shown.first_name} ${shown.last_name}` : undefined} />
      <div className="grid items-start gap-[var(--space-3)] md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <ParentCard title={`Attendance · ${monthName(today)}`} label="Attendance" cue="register">
          <div className="grid gap-[var(--space-3)]">
            {m.marked === 0 ? (
              <p className="text-[var(--ink-muted)]">No days marked yet this month.</p>
            ) : (
              <>
                <p>
                  <strong className="num text-[length:var(--text-title-page)]">
                    {m.in} of {m.marked}
                  </strong>{" "}
                  <span className="text-[var(--ink-muted)]">days in</span>
                </p>
                {m.late || m.away ? (
                  <p className="flex flex-wrap gap-[var(--space-3)]">
                    {m.late ? <Fact icon="late">{`Late ${times(m.late)}`}</Fact> : null}
                    {m.away ? <Fact icon="absent">{`Away ${times(m.away)}`}</Fact> : null}
                  </p>
                ) : null}
                <ParentMarks days={month} />
              </>
            )}
            {/* the year line only when it covers more than this month: with every mark in this month it repeated the month as "100% this year" (17 Dec audit) */}
            {y.percent !== null && year.length > month.length ? (
              <ShareBar share={y.percent} amber={y.percent < hope} label={`${y.percent}% of days in since ${dayWords(year[0].from_day)}`}>
                This year, {y.percent}% of days in
              </ShareBar>
            ) : null}
          </div>
        </ParentCard>
        <ParentCard title="Learning" cue="lesson">
          <div className="grid gap-[var(--space-3)]">
            {signed.map((n) => (
              <article key={n.assessment_key} data-signed-note className="grid gap-[var(--space-2)] border-t border-[var(--line)] pt-[var(--space-3)] first:border-t-0 first:pt-0">
                <h3 className="font-semibold">
                  {paperWords(n.assessment_key)}, week of {dayWords(n.week)}
                </h3>
                {PARTS.map((part) =>
                  n.words[part]?.length ? (
                    <section key={part} aria-label={heads[part]} data-state={PART_LOOK[part].tone} data-block="Note" className="b-learn">
                      <h4 className="b-learn-h">
                        <Icon name={PART_LOOK[part].icon} size={18} />
                        {heads[part]}
                      </h4>
                      <ul className="grid list-disc gap-[var(--space-1)] pl-[var(--space-4)]">
                        {n.words[part].map((w, i) => (
                          <li key={i}>{named(w)}</li>
                        ))}
                      </ul>
                    </section>
                  ) : null,
                )}
              </article>
            ))}
            {notes.length === 0 && signed.length === 0 ? (
              <div className="grid gap-[var(--space-2)]">
                <p>Notes from your child&apos;s educator will show here.</p>
                <ParentGos>
                  <ParentGo cue="ticket" href="/parent/send?kind=concern">
                    Ask the educator
                  </ParentGo>
                </ParentGos>
              </div>
            ) : (
              notes.map((n) => (
                <article key={`${n.week}-${n.sent_at}`} className="grid gap-[var(--space-1)] border-t border-[var(--line)] pt-[var(--space-3)] first:border-t-0 first:pt-0">
                  <h3 className="font-semibold">Week of {dayWords(n.week)}</h3>
                  <ul className="grid list-disc gap-[var(--space-1)] pl-[var(--space-4)]">
                    {n.words.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </article>
              ))
            )}
          </div>
        </ParentCard>
      </div>
    </ParentFrame>
  );
}
