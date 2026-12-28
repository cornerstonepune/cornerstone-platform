import { ParentCard, ParentFrame, ParentHead } from "@/components/parent-frame";
import { DayChips, ParentLessons } from "@/components/parent-lessons";
import { partOn } from "@/lib/parent-pages";
import { parentPage } from "@/lib/parent-session";
import { addDays, schoolWeekOf, weekdayName, dayWords, dayToShow } from "@/lib/parent-week";
import { subjectLooks } from "@/lib/subject-looks";
import { parentCareStatus, parentChildren, parentWeek } from "../data";
import { schoolToday } from "@/lib/school-clock";

const realDay = (d: string) => {
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
};

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// SO-parent-console, /parent/timetable (ADR 0192; one kit, ADR 0213 B4): the shown child's class's week, one day at a time, as the school's live timetable has it. Day chips Monday to
// Friday (`?day=`; today, or the next school day, when none is asked); the day's lessons as rows. The child is checked by the database (`pii.parent_week`
// returns nothing for a child that is not the signed-in parent's), and a child in the address that is not one of the family's is never shown: the first is.
export default async function ParentTimetablePage({ searchParams }: Props) {
  const q = await searchParams;
  const me = await parentPage();
  await partOn("timetable");
  const kids = await parentChildren(me.id);
  const shown = kids.find((k) => k.child_id === q.child) ?? kids[0];
  const today = await schoolToday();
  const asked = q.day && /^\d{4}-\d{2}-\d{2}$/.test(q.day) && realDay(q.day) ? q.day : undefined; // 2026-13-45 is not a day: today instead
  const week = schoolWeekOf(asked ?? today);
  const lessons = shown ? await parentWeek(me.id, shown.child_id, week) : [];
  const day = dayToShow(lessons, today, asked);
  const grade = shown ? (await parentCareStatus(me.id, `${today.slice(0, 7)}-01`)).find((c) => c.child_id === shown.child_id)?.grade : null;
  const days = [0, 1, 2, 3, 4].map((n) => addDays(week, n));
  const href = (d: string) => `/parent/timetable?${new URLSearchParams({ ...(q.child ? { child: q.child } : {}), day: d })}`;

  return (
    <ParentFrame me={me} child={q.child} trail={[["Timetable"]]}>
      <ParentHead
        title="Timetable"
        cue="lesson"
        line={day ? [shown?.first_name, grade, `${weekdayName(day, "long")} ${dayWords(day)}`].filter(Boolean).join(" · ") : undefined}
      />
      {day ? (
        <div className="grid max-w-180 gap-[var(--space-3)]">
          <DayChips days={days} shown={day} href={href} />
          <ParentCard title={`${weekdayName(day, "long")} ${dayWords(day)}`} label={`${weekdayName(day, "long")}'s timetable`}>
            <ParentLessons label={`${weekdayName(day, "long")}'s lessons`} lessons={lessons.filter((l) => l.on_date === day)} looks={await subjectLooks()} />
          </ParentCard>
        </div>
      ) : (
        <ParentCard title="Not published yet" className="max-w-180">
          <p>Your child&apos;s timetable will show here once the school publishes it.</p>
          <p className="text-[var(--ink-muted)]">Each school day&apos;s lessons, in order, with the time each starts. Until then, the class educator shares the week on WhatsApp.</p>
        </ParentCard>
      )}
    </ParentFrame>
  );
}
