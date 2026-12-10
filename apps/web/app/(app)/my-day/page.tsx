import { redirect } from "next/navigation";
import { myRights, requireRight } from "@/lib/rights";
import { homeFor } from "@/lib/page-rights";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import Link from "@/components/link";
import { EmptyState } from "@/components/empty-state";
import { Screen } from "@/components/app-frame";
import { TaughtNotice } from "@/components/taught-notice";
import { requireStaff } from "@/lib/auth";
import { isDay } from "@/lib/educator/period";
import { addDays, dateWords, doneCards, lanes, narrowDone, periodOf, waitingCards, windowOf } from "@/lib/my-day";
import { finishedIn } from "@/lib/my-day-done";
import { grades } from "@/lib/queries";
import { schoolToday } from "@/lib/school-clock";
import { subjectLooks } from "@/lib/subject-looks";
import { dayWords } from "@/lib/today";
import { myLessons, schoolCounts, schoolVersion, todayBadge } from "@/lib/today-data";
import { DOORS, open as door, type Door } from "@/lib/today-doors";
import { waiting, type Wait } from "@/lib/today-school";
import { anyFilter, myWork, narrowTasks, waitingRows, workFilters, WORK_GROUPS } from "@/lib/today-waiting";
import { MyBoard } from "./my-day-board";
import { DaySwitch } from "./my-day-switch";
import { lessonPanel, MyLessons } from "./my-day-lessons";
import { Section } from "@/components/section";
import { KnowNote, todayAt, workPanel } from "./waiting-work";
import { DayTabs } from "./day-tabs";

// My day (CP-69, specs/CP-69/spec.md; the page that was Today, one address `/my-day`, the old `/my-day` answers 308 here with its query).
// One table per view (ADR 0213, P6; Nimish 10 Dec): tabs choose my lessons for the chosen day (each subject in its colour, a lesson opening
// on the right to what to prepare) or what waits on me (`?show=work`: one grid grouped by urgency, with Done for the period chosen); Notes is
// the third tab. The day, the view, the period and every filter are in the address, so a link says what it shows.
const DOOR: Record<Wait["key"], () => Door> = { clash: DOORS.moves, draft: DOORS.draft, late: DOORS.notes, undone: DOORS.staff, materials: DOORS.materials };

export default async function MyDay({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff();
  // a person without My day (the Office) lands on their own first line, never on a refusal (ADR 0198)
  if (!(await requireRight("today"))) redirect(homeFor(await myRights()));
  const q = await searchParams;
  // the work tab is open when asked for, or when the address narrows or opens the work (a filter, a stage, a row opened on the right)
  const show = q.show === "work" || (q.show !== "lessons" && (["kind", "group", "subject", "class", "lane", "all"].some((k) => q[k]) || q.open?.startsWith("wait:"))) ? "work" : "lessons";
  const today = await schoolToday();
  // a day in the address that is not a date is no day: the page opens on today rather than on "not found"
  const day = isDay(q.day) ? q.day : today;
  const period = periodOf(q.period);
  const school = await schoolVersion(me);
  const [lessons, work, looks, names, counts, notes] = await Promise.all([myLessons(me, day), myWork(me), subjectLooks(), grades(), school ? schoolCounts(me) : null, todayBadge(me)]);
  const tasks = work?.tasks ?? null;
  const { f, classes } = workFilters(q, tasks ?? [], work?.subjects ?? []);
  const kinds = f.kind ? [f.kind] : f.group ? WORK_GROUPS.find((g) => g.key === f.group)!.kinds : null;
  // the school's own counts show with no filter chosen, as every class's
  const schoolRows = anyFilter(f) || !counts?.ok ? [] : waiting(counts.value);
  const cards = waitingCards(narrowTasks(tasks ?? [], f), schoolRows, (w) => door(DOOR[w.key]()), (k) => todayAt(q, { open: `wait:${k}` }));
  const finished = await finishedIn(me, windowOf(day, period), school).catch(() => []);
  const board = lanes(cards, doneCards(narrowDone(finished, { section: f.section, kinds: kinds ?? undefined })));
  const chosen = parseOpen(q.open);
  // a card opens its own kind and class; an address that names a whole group of work (`wait:group-answers`: the links in lib/todo.ts, old bookmarks) opens that group
  const row = chosen?.kind === "wait" ? (cards.find((c) => c.row.key === chosen.id)?.row ?? waitingRows([], () => null, narrowTasks(tasks ?? [], f)).find((r) => r.key === chosen.id)) : undefined;
  const lessonOpen = chosen?.kind === "lesson" ? chosen.id : null;
  const list = lessons.ok ? lessons.value.lessons : [];
  const scope = lessons.ok ? lessons.value.scope : "mine";
  const waitingCount = cards.length;
  const stage = [dayWords(day), scope === "school" || school ? "every class" : ""].filter(Boolean).join(" · ");
  const opened = row ? workPanel(row, { q, tab: q.tab, page: Math.max(1, Number(q.page) || 1), closeHref: todayAt(q) }) : await lessonPanel(me, list, lessonOpen, todayAt({ ...q, day }, { open: undefined }));
  return (
    <Screen
      stage={stage}
      title="My day"
      purpose={show === "work" ? "What is waiting on you, most urgent first. A row opens its work on the right." : "Your lessons for the day. A lesson's name opens what to prepare."}
      action={<DaySwitch words={dateWords(day)} prev={todayAt(q, { day: addDays(day, -1), open: undefined })} next={todayAt(q, { day: addDays(day, 1), open: undefined })} today={todayAt(q, { day: undefined, open: undefined })} isToday={day === today} at={todayAt(q, { day: undefined, open: undefined })} day={day} />}
      next={null}
      panel={
        <DetailPanel
          open={opened}
          summary={{ title: "My day", stats: [{ id: "lessons", n: list.length, line: list.length === 1 ? "lesson" : "lessons" }, { id: "waiting", n: waitingCount, line: "waiting on you" }, { id: "notes", n: notes, line: notes === 1 ? "note to confirm" : "notes to confirm" }, { id: "done", n: board[3].count, line: "finished" }] }}
        />
      }
    >
      <DayTabs waiting={waitingCount} notes={notes} show={show} />
      <TaughtNotice q={q} />
      {show === "lessons" && !lessons.ok ? <EmptyState>{lessons.down ? `Your lessons could not be read just now. ${lessons.words}` : lessons.words}</EmptyState> : null}
      {show === "lessons" && lessons.ok ? (
        <Section title="Lessons" count={list.length} why={lessons.value.note && !list.length ? lessons.value.note : "A lesson's name opens what to prepare. Open lesson records it."} aside={<Link href="/timetable">Whole week</Link>} label={`Lessons on ${dayWords(day)}`}>
          <MyLessons lessons={list} scope={scope} open={lessonOpen} q={{ ...q, day }} looks={looks} gradeName={names.name} />
        </Section>
      ) : null}
      {show === "lessons" ? null : tasks ? <MyBoard lanes={board} q={q} day={day} period={period} f={f} classes={classes} subjects={work?.subjects ?? []} /> : <p className="b-muted" data-unread="tasks">What waits on you could not be read just now.</p>}
      {show === "work" && tasks ? <KnowNote me={me} f={f} subjects={work?.subjects ?? []} /> : null}
    </Screen>
  );
}
