import { sql } from "@/lib/db";
import type { LearningKind, Went } from "@/lib/loop-words";

// The two feedback loops' reads (ADR 0274). The website reads the tables (CP-27); each page checks its right before it calls these.
// Staff names come from `staff_list` (lib/work.ts staffNames), never pii.staff.

const SHORT = (d: string | Date) =>
  new Date(typeof d === "string" ? `${d.slice(0, 10)}T00:00:00Z` : d).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).replace("Sept", "Sep");

/** What this person said about this lesson, if anything. */
export async function myLessonFeedback(staff: string | undefined, session: string): Promise<{ went: Went; words: string | null; when: string } | null> {
  if (!staff) return null;
  const [r] = await sql<{ went: Went; words: string | null; at: Date }[]>`
    select went, words, updated_at as at from lesson_feedback where session_id = ${session}::uuid and staff_id = ${staff}::uuid`;
  return r ? { went: r.went, words: r.words, when: `on ${SHORT(r.at)}` } : null;
}

export type FeedbackLine = { id: string; on_day: string; went: Went; words: string | null; staff_id: string; class_id: string; klass: string; grade: string; session_id: string };

/** Every word said about one activity, newest first. */
export async function activityFeedback(code: string): Promise<FeedbackLine[]> {
  return sql<FeedbackLine[]>`
    select f.id, f.on_day::text, f.went, f.words, f.staff_id::text, f.class_id::text, sc.label as klass, sc.grade_code as grade, f.session_id::text
    from lesson_feedback f join school_class sc on sc.id = f.class_id
    where f.activity_code = ${code}
    order by f.on_day desc, f.updated_at desc
    limit 200`;
}

export type PlanWent = {
  key: string;
  kind: "activity" | "lesson";
  code: string;
  name: string;
  grade: string;
  told: number;
  well: number;
  mixed: number;
  not: number;
  last_day: string;
  last_words: string | null;
  look: boolean;
};

/** Each lesson plan with how it went: activities by code, written maths lessons by lesson, and lessons with neither by what the timetable
 *  said. "Needs a look": two or more said it didn't work, or a third or more of what was said is "didn't work". */
export async function plansWent(): Promise<PlanWent[]> {
  return sql<PlanWent[]>`
    with f as (
      select f.*, sc.grade_code,
             case when f.activity_code is not null then 'activity' when f.lesson_id is not null then 'lesson' else 'session' end as kind,
             coalesce(f.activity_code, f.lesson_id::text, nullif(btrim(x.text), ''), 'Lesson') as key
      from lesson_feedback f join school_class sc on sc.id = f.class_id join session x on x.id = f.session_id
    )
    select f.key, min(f.kind) as kind,
           coalesce(min(a.code), min(l.code), f.key) as code,
           coalesce(min(a.name), min(l.title), f.key) as name,
           min(f.grade_code) as grade,
           count(*)::int as told,
           count(*) filter (where f.went = 'well')::int as well,
           count(*) filter (where f.went = 'mixed')::int as mixed,
           count(*) filter (where f.went = 'not')::int as "not",
           max(f.on_day)::text as last_day,
           (array_agg(f.words order by f.on_day desc, f.updated_at desc) filter (where f.words is not null))[1] as last_words,
           (count(*) filter (where f.went = 'not') >= 2 or count(*) filter (where f.went = 'not') * 3 >= count(*)) and count(*) filter (where f.went = 'not') > 0 as look
    from f
    left join activity a on a.tenant_id = f.tenant_id and a.code = f.activity_code
    left join lesson l on l.id = f.lesson_id
    group by f.key
    order by look desc, max(f.on_day) desc`;
}

export type Learning = { id: string; kind: LearningKind; words: string; by_staff: string; created_at: Date };

export async function eventLearnings(event: string): Promise<Learning[]> {
  return sql<Learning[]>`
    select id::text, kind, words, by_staff::text, created_at from event_learning
    where event_id = ${event}::uuid and removed_at is null order by created_at`;
}

export type Before = { id: string; name: string; on_date: string; learnings: Learning[] };

/** The same event before this one, newest first, each with its learnings (only those that have any; at most three). */
export async function learningsBefore(event: string): Promise<Before[]> {
  const earlier = await sql<{ id: string; name: string; on_date: string }[]>`select id::text, name, on_date::text from public.event_before(${event}::uuid)`;
  if (!earlier.length) return [];
  const rows = await sql<(Learning & { event_id: string })[]>`
    select id::text, event_id::text, kind, words, by_staff::text, created_at from event_learning
    where event_id = any(${earlier.map((e) => e.id)}::uuid[]) and removed_at is null order by created_at`;
  return earlier
    .map((e) => ({ ...e, learnings: rows.filter((r) => r.event_id === e.id) }))
    .filter((e) => e.learnings.length)
    .slice(0, 3);
}

/** Whether this person may say how the lesson went, as the database's door (lesson_feedback_save) asks: they taught the class that day
 *  (class teacher or subject educator, or led it), or they hold a coordinator, head, founder or owner role, on the list or granted. */
export async function mayTellHow(staff: string | undefined, session: string): Promise<boolean> {
  if (!staff) return false;
  const [r] = await sql<{ ok: boolean }[]>`
    select exists (
      select from session x join school_day d on d.id = x.school_day_id
      where x.id = ${session}::uuid and (x.led_by_staff_id = ${staff}::uuid or exists (
        select from staff_role_grant g where g.staff_id = ${staff}::uuid and g.school_class_id = x.school_class_id
        and g.valid_from <= d.on_date and (g.valid_to is null or g.valid_to > d.on_date)))
      or exists (select from staff s where s.id = ${staff}::uuid and s.role_code in ('coordinator', 'head', 'founder', 'owner'))
      or exists (select from staff_role_grant g where g.staff_id = ${staff}::uuid and g.role_code in ('coordinator', 'head', 'founder', 'owner')
        and g.valid_from <= current_date and (g.valid_to is null or g.valid_to > current_date))) as ok`;
  return !!r?.ok;
}
