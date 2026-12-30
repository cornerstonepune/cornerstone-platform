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
import { subjectLooks } from "@/lib/subject-looks";
import { firstOpenClash } from "@/lib/timetable-ui";
import { dayWords } from "@/lib/today";
import { myLessons, schoolCounts, schoolVersion, todayBadge, type MyLesson } from "@/lib/today-data";
import { DOORS, open as door, type Door } from "@/lib/today-doors";
import { paymentsWaiting, waiting, type Wait } from "@/lib/today-school";
import { anyFilter, myWork, narrowTasks, waitingRows, workFilters, WORK_GROUPS } from "@/lib/today-waiting";
import { MyBoard } from "./my-day-board";
import { DaySwitch } from "./my-day-switch";
import { lessonPanel } from "./my-day-lessons";
import { Timeline } from "./day-flow";
import { CheckInRow, DueToday, MyClass, NowCard, nowAndNext } from "./today";
import { MyJobs, WaitingOnYou } from "./my-jobs";
import { SchoolFigures } from "./school-figures";
import { NoteButton } from "./note-button";
import { inToday, periodNumbers, reachable, supportOf } from "@/lib/today-educator";
import { moneyAccess } from "@/lib/money-access";
import { observationAreas } from "@/lib/observations";
import { roleWords } from "../children/parents/ticket-block";
import { myCheckIn, schoolDayToday } from "@/lib/checkin";
import { dayCounts, paymentsToCheck } from "@/lib/day-counts";
import { myOpenTickets, myRegisters, ticketNames } from "@/lib/day-flow";
import { nowAtSchool, schoolToday, schoolZone } from "@/lib/school-clock";
import { subjectLabels } from "@/lib/timetable-grid";
import { classWords } from "@/lib/voice-types";
import { myVoice, voiceOn } from "@/lib/voice";
import { Section } from "@/components/section";
import { KnowNote, todayAt, workPanel } from "./waiting-work";
import { DayTabs } from "./day-tabs";
import { events as workEvents, onMe, staffNames, tasks as workTasks } from "@/lib/work";
import { OnMe, TAGS, TYPES, waitingOnMe, type Tag } from "./on-me";
import { AskOnMe } from "./ask-on-me";

// My day (CP-69, specs/CP-69/spec.md; the page that was Today, one address `/my-day`, the old `/my-day` answers 308 here with its query).
// One table per view (ADR 0213, P6; Nimish 10 Dec): tabs choose my lessons for the chosen day (each subject in its colour, a lesson opening
// on the right to what to prepare) or what waits on me (`?show=work`: one grid grouped by urgency, with Done for the period chosen); Notes is
// the third tab. The day, the view, the period and every filter are in the address, so a link says what it shows.
const DOOR: Record<Wait["key"], () => Door> = { clash: DOORS.moves, draft: () => DOORS.draft(), late: DOORS.notes, undone: DOORS.staff, materials: DOORS.materials, pay: DOORS.payments };

export default async function MyDay({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireStaff();
  // a person without My day (the Office) lands on their own first line, never on a refusal (ADR 0198)
  if (!(await requireRight("today"))) redirect(homeFor(await myRights()));
  const q = await searchParams;
  // the work tab is open when asked for, or when the address narrows or opens the work (a filter, a stage, a row opened on the right)
  const workAsked = q.show === "work" || (q.show !== "lessons" && q.show !== "onme" && (["kind", "group", "subject", "class", "lane", "all"].some((k) => q[k]) || q.open?.startsWith("wait:")));
  // My jobs (On me, ADR 0260) exists while Work is open to the person (myRights is read once per request, by the frame too). Today is the
  // page's default (ADR 0263): its jobs show on the Today scroll, and the full list is the My jobs tab
  // read side by side, not one after another (22 Dec 2026: My day's reads queued on CI's three connections, u65)
  const [rights, today, school] = await Promise.all([myRights(), schoolToday(), schoolVersion(me)]);
  const workOn = rights.includes("work");
  const onMeNear = workOn && q.show === "onme";
  const tag = TAGS.find((t) => t === q.tag) ?? "all";
  const nowMs = new Date().getTime();
  // a day in the address that is not a date is no day: the page opens on today rather than on "not found"
  const day = isDay(q.day) ? q.day : today;
  const period = periodOf(q.period);
  // what was finished, the subject names and whether Notes opens are asked beside the rest, not after them
  const finishedP = finishedIn(me, windowOf(day, period), school).catch(() => []);
  const labelsP = subjectLabels();
  // the Notes tab only where the Notes page opens for this person (as notes/page.tsx decides): a coordinator while voice notes
  // are on, an educator with a voice class or a note of hers (walk, 21 Dec: a G1 class educator's tab led to "not found")
  const notesOpenP = me.role === "coordinator" ? voiceOn() : myVoice(me).then(Boolean, () => false);
  for (const p of [finishedP, labelsP, notesOpenP]) p.catch(() => {});
  const [lessons, work, looks, names, counts, notes, mine, asked, people, owned] = await Promise.all([
    myLessons(me, day), myWork(me), subjectLooks(), grades(), school ? schoolCounts(me) : null, todayBadge(me),
    workOn ? onMe().catch(() => null) : null,
    onMeNear && tag === "asked" ? workTasks("asked").catch(() => null) : null,
    onMeNear ? staffNames().catch(() => []) : [],
    onMeNear ? workEvents().catch(() => []) : [],
  ]);
  const notesOpen = await notesOpenP;
  const show: "lessons" | "work" | "onme" = workOn && mine && q.show === "onme" ? "onme" : workAsked ? "work" : "lessons";
  const parentTickets = show === "onme" ? ((await myOpenTickets().catch(() => null)) ?? []) : [];
  const parentNames = await ticketNames(parentTickets);
  const tasks = work?.tasks ?? null;
  const { f, classes } = workFilters(q, tasks ?? [], work?.subjects ?? []);
  const kinds = f.kind ? [f.kind] : f.group ? WORK_GROUPS.find((g) => g.key === f.group)!.kinds : null;
  // the school's own counts show with no filter chosen, as every class's
  const schoolRows = anyFilter(f) ? [] : [...(counts?.ok ? waiting(counts.value) : []), ...paymentsWaiting(await paymentsToCheck())];
  // the clash card opens the timetable on the class and fortnight of the first clash, read only when there is one
  const clashAt = schoolRows.some((w) => w.key === "clash" && w.n > 0) ? await firstOpenClash(today).catch(() => null) : null;
  const draftAt = counts?.ok ? counts.value.drafts.rows[0]?.fortnight : undefined;
  const doorOf = (w: Wait) => (w.key === "clash" ? DOORS.moves(clashAt ?? undefined) : w.key === "draft" ? DOORS.draft(draftAt) : DOOR[w.key]());
  const cards = waitingCards(narrowTasks(tasks ?? [], f), schoolRows, (w) => door(doorOf(w)), (k) => todayAt(q, { open: `wait:${k}` }));
  const finished = await finishedP;
  const board = lanes(cards, doneCards(narrowDone(finished, { section: f.section, kinds: kinds ?? undefined })));
  const chosen = parseOpen(q.open);
  // a card opens its own kind and class; an address that names a whole group of work (`wait:group-answers`: the links in lib/todo.ts, old bookmarks) opens that group
  const row = chosen?.kind === "wait" ? (cards.find((c) => c.row.key === chosen.id)?.row ?? waitingRows([], () => null, narrowTasks(tasks ?? [], f)).find((r) => r.key === chosen.id)) : undefined;
  const lessonOpen = chosen?.kind === "lesson" ? chosen.id : null;
  const list = lessons.ok ? lessons.value.lessons : [];
  const scope = lessons.ok ? lessons.value.scope : "mine";
  // the tab says what waits with no filter on, as the Notes page's row of tabs does (ADR 0330)
  const waitingCount = (await dayCounts(me)).waiting ?? 0;
  // the day itself is said once, by the day switch beside the title (17 Dec audit: it was said twice)
  const stage = scope === "school" || school ? "Every class" : "";
  // the day as it runs (ADR 0239): the steps around the lessons are today's alone; another day is its lessons
  const labels = await labelsP;
  // Today reads its parts whether or not the timetable answers: what is due, the class and the jobs stand on their own (ADR 0263)
  const flow = show === "lessons" && day === today ? await dayFlow(me, list, today) : null;
  const lessonWords = lessons.ok ? null : lessons.down ? `Your lessons could not be read just now. ${lessons.words}` : lessons.words;
  const subjectOf = (l: MyLesson) => (l.subject && labels.get(l.subject)) || l.name;
  const classOf = (l: MyLesson) => classWords({ grade: l.class.grade, section: l.class.section, gradeName: names.name(l.class.grade) });
  // a leader sees the day of every class as one board, so no one lesson stands as hers now
  const classesOn = new Set(list.map(classOf)).size;
  const planHref = (l: MyLesson) => todayAt({ ...q, day }, { open: `lesson:${l.session_id}` });
  const opened = row ? workPanel(row, { q, tab: q.tab, page: Math.max(1, Number(q.page) || 1), closeHref: todayAt(q) }) : await lessonPanel(me, list, lessonOpen, todayAt({ ...q, day }, { open: undefined }));
  return (
    <Screen
      stage={stage}
      title="My day"
      purpose=""
      // a day is chosen for the lessons alone: your jobs and what waits are today's whichever day was open (ADR 0295)
      action={show !== "lessons" ? undefined : <DaySwitch words={dateWords(day)} prev={todayAt(q, { day: addDays(day, -1), open: undefined })} next={todayAt(q, { day: addDays(day, 1), open: undefined })} today={todayAt(q, { day: undefined, open: undefined })} isToday={day === today} at={todayAt(q, { day: undefined, open: undefined })} day={day} />}
      next={null}
      panel={
        <DetailPanel
          open={opened}
          // "waiting on you" left the stats: the Waiting on you tab already carries the count (17 Dec audit: said twice)
          summary={{ title: "My day", stats: show === "onme" ? [] : [{ id: "notes", n: notes, line: notes === 1 ? "note to confirm" : "notes to confirm" }, { id: "done", n: board[3].count, line: "finished" }].filter((s) => s.n) }}
        />
      }
    >
      <DayTabs waiting={waitingCount} notes={notesOpen ? notes : undefined} notesOpen={notesOpen} show={show} onMe={workOn && mine ? { count: waitingOnMe(mine) } : undefined} />
      <TaughtNotice q={q} />
      {show === "lessons" ? (
        <>
          {flow ? (
            <div className="b-today" data-today="">
              {flow.figures || (flow.kids.length && flow.areas.length && flow.mayNote) ? (
                <div className="b-today-top">
                  {flow.figures ? <SchoolFigures {...flow.figures} lateNotes={counts?.ok ? counts.value.late_notes : null} notDone={counts?.ok ? Math.max(0, counts.value.last_week.sessions_planned - counts.value.last_week.sessions_done) : null} /> : null}
                  {flow.kids.length && flow.areas.length && flow.mayNote ? (
                    <div className="b-today-note">
                      <NoteButton kids={flow.kids} areas={flow.areas} today={today} />
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className="b-today-grid">
                <div className="b-today-col">
                  {flow.figures && lessons.ok && (classesOn > 3 || !list.length) ? null : <NowCard words={lessonWords} nn={nowAndNext(list, flow.now)} periods={flow.periods} looks={looks} subjectOf={subjectOf} classOf={classOf} planHref={planHref} />}
                  {workOn ? <MyJobs mine={mine} today={today} /> : null}
                  <WaitingOnYou cards={cards} count={waitingCount} />
                </div>
                <div className="b-today-col">
                  <DueToday leader={!!flow.figures} today={today} zone={flow.zone} check={flow.check} checkIn={flow.check ? <CheckInRow check={flow.check} zone={flow.zone} mayNameWifi={flow.setup} firstName={me.name.split(" ")[0] ?? ""} /> : null} registers={flow.open ? flow.registers : flow.registers && []} tickets={flow.tickets} claims={flow.claims} names={flow.names} roles={flow.roles} now={flow.at} />
                  <MyClass registers={flow.registers} support={flow.support} open={flow.open} />
                </div>
              </div>
            </div>
          ) : null}
          {lessonWords && !flow ? <EmptyState>{lessonWords}</EmptyState> : null}
          {lessons.ok ? (
          <div className="b-day" data-day-layout="lessons">
          <Section id="step-day" title={classesOn > 3 ? "Every class today" : flow ? "Your lessons today" : "Lessons"} count={list.length} why={list.length || !lessons.value.note ? undefined : <>{lessons.value.note}</>} aside={<Link href="/timetable" data-whole-week>Whole week</Link>} label={`Lessons on ${dayWords(day)}`}>
            <Timeline lessons={list} open={lessonOpen} openHref={(l) => todayAt({ ...q, day }, { open: l.session_id === lessonOpen ? undefined : `lesson:${l.session_id}` })} looks={looks} subjectOf={subjectOf} classOf={classOf} now={flow?.now ?? null} periods={flow?.periods} />
          </Section>
          </div>
          ) : null}
        </>
      ) : null}
      {show === "onme" && mine ? (
        <OnMe
          rows={mine}
          asked={asked}
          tag={tag as Tag}
          type={TYPES.find((y) => y === q.type) ?? null}
          today={today}
          me={me.id ?? ""}
          people={people}
          events={owned.filter((e) => e.owner_id === me.id && e.state === "planning")}
          tickets={parentTickets}
          names={parentNames}
          looks={new Map([...labels].flatMap(([code, words]) => (looks[code] ? [[words, looks[code]] as const] : [])))}
          now={nowMs}
        />
      ) : null}
      {show === "onme" && mine ? <AskOnMe /> : null}
      {show !== "work" ? null : tasks ? <MyBoard lanes={board} q={q} day={day} period={period} f={f} classes={classes} subjects={work?.subjects ?? []} /> : <p className="b-muted" data-unread="tasks">What waits on you could not be read just now.</p>}
      {show === "work" && tasks ? <KnowNote me={me} f={f} subjects={work?.subjects ?? []} /> : null}
    </Screen>
  );
}

/** What Today reads beyond the lessons (ADR 0263), each on its own: a part that fails says so and the others still show. */
async function dayFlow(me: Awaited<ReturnType<typeof requireStaff>>, list: readonly MyLesson[], today: string) {
  const zone = await schoolZone();
  const rights = await myRights();
  // the school figures are for whoever reads every class (the school version of My day): a narrower reach would see a part as the whole
  const leader = await schoolVersion(me);
  const [check, registers, tickets, now, periods, roles, areas, gate, money, open] = await Promise.all([
    myCheckIn(),
    myRegisters(me.email, today, zone),
    myOpenTickets(),
    nowAtSchool(),
    periodNumbers([...new Set(list.map((l) => l.period_id))]),
    roleWords().catch(() => new Map<string, string>()),
    observationAreas().catch(() => []),
    leader ? inToday(today) : null,
    // a founder's only: the claims are one press from here, now that they sit inside Money out (ADR 0322)
    rights.includes("finance") ? moneyAccess(me) : null,
    schoolDayToday().catch(() => true),
  ]);
  const onRegister = (registers ?? []).flatMap((r) => r.kids.filter((k) => k.name).map((k) => ({ id: k.id, name: k.name, klass: r.name })));
  const may = await reachable(onRegister.map((k) => k.id));
  const kids = onRegister.filter((k) => may.has(k.id));
  const [names, support] = await Promise.all([ticketNames(tickets), supportOf(kids.map((k) => k.id), today)]);
  const lateAsks = tickets ? tickets.filter((t) => t.late).length : null;
  return {
    open, check, registers, tickets, claims: money ? money.counts : null, names, now, at: Date.now(), zone, setup: rights.includes("setup"), periods, roles, areas, kids, support,
    mayNote: rights.includes("children"),
    figures: leader ? { inToday: gate, lateAsks } : null,
  };
}
