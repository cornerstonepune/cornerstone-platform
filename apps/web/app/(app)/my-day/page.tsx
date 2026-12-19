import { redirect } from "next/navigation";
import { myRights, requireRight } from "@/lib/rights";
import { homeFor } from "@/lib/page-rights";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import Link from "@/components/link";
import { Icon } from "@/lib/icons";
import { EmptyState } from "@/components/empty-state";
import { Screen } from "@/components/app-frame";
import { TaughtNotice } from "@/components/taught-notice";
import { requireStaff } from "@/lib/auth";
import { isDay } from "@/lib/educator/period";
import { addDays, dateWords, doneCards, lanes, narrowDone, periodOf, waitingCards, windowOf } from "@/lib/my-day";
import { finishedIn } from "@/lib/my-day-done";
import { grades } from "@/lib/queries";
import { subjectLook, subjectLooks, type Looks } from "@/lib/subject-looks";
import { dayWords } from "@/lib/today";
import { myLessons, schoolCounts, schoolVersion, todayBadge, type MyLesson } from "@/lib/today-data";
import { DOORS, open as door, type Door } from "@/lib/today-doors";
import { waiting, type Wait } from "@/lib/today-school";
import { anyFilter, myWork, narrowTasks, waitingRows, workFilters, WORK_GROUPS } from "@/lib/today-waiting";
import { MyBoard } from "./my-day-board";
import { DaySwitch } from "./my-day-switch";
import { lessonPanel } from "./my-day-lessons";
import { AssessStep, AttendanceStep, CheckInStep, FlowStrip, ParentsStep, StepTitle, Timeline, type Step } from "./day-flow";
import { myCheckIn } from "@/lib/checkin";
import { classLabels, myOpenTickets, myRegisters, ticketNames } from "@/lib/day-flow";
import { nowAtSchool, schoolToday, schoolZone } from "@/lib/school-clock";
import { subjectLabels } from "@/lib/timetable-grid";
import { classWords } from "@/lib/voice-types";
import { Section } from "@/components/section";
import { KnowNote, todayAt, workPanel } from "./waiting-work";
import { DayTabs } from "./day-tabs";
import { events as workEvents, staffNames, tasks as workTasks } from "@/lib/work";
import { OnMe, TAGS, waitingOnMe, type Tag } from "./on-me";
import { AskOnMe } from "./ask-on-me";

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
  const workAsked = q.show === "work" || (q.show !== "lessons" && q.show !== "onme" && (["kind", "group", "subject", "class", "lane", "all"].some((k) => q[k]) || q.open?.startsWith("wait:")));
  // On me (ADR 0260) exists while Work is open to the person (myRights is read once per request, by the frame too); it is asked for, or the page's
  // default when the address says nothing else and the person has an open task
  const workOn = (await myRights()).includes("work");
  const bare = !q.show && !workAsked && !["day", "open", "period"].some((k) => q[k]);
  const onMeNear = workOn && (q.show === "onme" || bare);
  const tag = TAGS.find((t) => t === q.tag) ?? "all";
  const today = await schoolToday();
  // a day in the address that is not a date is no day: the page opens on today rather than on "not found"
  const day = isDay(q.day) ? q.day : today;
  const period = periodOf(q.period);
  const school = await schoolVersion(me);
  const [lessons, work, looks, names, counts, notes, mine, asked, people, owned] = await Promise.all([
    myLessons(me, day), myWork(me), subjectLooks(), grades(), school ? schoolCounts(me) : null, todayBadge(me),
    workOn ? workTasks("mine").catch(() => null) : null,
    onMeNear && tag === "asked" ? workTasks("asked").catch(() => null) : null,
    onMeNear ? staffNames().catch(() => []) : [],
    onMeNear ? workEvents().catch(() => []) : [],
  ]);
  const onMeDefault = bare && !!mine?.some((t) => t.state !== "done");
  const show: "lessons" | "work" | "onme" = workOn && mine && (q.show === "onme" || onMeDefault) ? "onme" : workAsked ? "work" : "lessons";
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
  // the day itself is said once, by the day switch beside the title (17 Dec audit: it was said twice)
  const stage = scope === "school" || school ? "Every class" : "";
  // the day as it runs (ADR 0239): the steps around the lessons are today's alone; another day is its lessons
  const labels = await subjectLabels();
  const flow = show === "lessons" && day === today && lessons.ok ? await dayFlow(me, list, looks, names.name) : null;
  const opened = row ? workPanel(row, { q, tab: q.tab, page: Math.max(1, Number(q.page) || 1), closeHref: todayAt(q) }) : await lessonPanel(me, list, lessonOpen, todayAt({ ...q, day }, { open: undefined }));
  return (
    <Screen
      stage={stage}
      title="My day"
      purpose={show === "onme" ? "What is pending on you across classes and events, most urgent first. A task opens on its own page." : show === "work" ? "What is waiting on you, most urgent first. A row opens its work on the right." : "Your day in order: check in, teach each lesson, take attendance, answer parents."}
      action={<DaySwitch words={dateWords(day)} prev={todayAt(q, { day: addDays(day, -1), open: undefined })} next={todayAt(q, { day: addDays(day, 1), open: undefined })} today={todayAt(q, { day: undefined, open: undefined })} isToday={day === today} at={todayAt(q, { day: undefined, open: undefined })} day={day} />}
      next={null}
      panel={
        <DetailPanel
          open={opened}
          // "waiting on you" left the stats: the Waiting on you tab already carries the count (17 Dec audit: said twice)
          summary={{ title: "My day", stats: [{ id: "lessons", n: list.length, line: list.length === 1 ? "lesson" : "lessons" }, { id: "notes", n: notes, line: notes === 1 ? "note to confirm" : "notes to confirm" }, { id: "done", n: board[3].count, line: "finished" }] }}
        />
      }
    >
      <DayTabs waiting={waitingCount} notes={notes} show={show} onMe={workOn && mine ? { count: waitingOnMe(mine, today), isDefault: onMeDefault } : undefined} />
      <TaughtNotice q={q} />
      {show === "lessons" && !lessons.ok ? <EmptyState>{lessons.down ? `Your lessons could not be read just now. ${lessons.words}` : lessons.words}</EmptyState> : null}
      {show === "lessons" && lessons.ok ? (
        <>
          {flow ? <FlowStrip steps={flow.steps} /> : null}
          {/* the page's full width (Nimish 18 Dec: "its in half"): on a wide screen the lessons fill the left in time order, side by side,
              and the other steps stand in a column on the right; on a phone one column in the day's order */}
          <div className="b-day" data-day-layout={flow ? "steps" : "lessons"}>
          {flow?.check ? <CheckInStep n={1} check={flow.check} zone={flow.zone} mayNameWifi={flow.setup} firstName={me.name.split(" ")[0] ?? ""} /> : null}
          <Section id="step-day" title={flow ? <StepTitle n={flow.check ? 2 : 1} words="Your day" done={!!list.length && list.every((l) => l.state === "done")} /> : "Lessons"} count={list.length} why={lessons.value.note && !list.length ? lessons.value.note : "A lesson opens its plan and materials. After it, record the rubric and how it went."} aside={<Link href="/timetable" data-whole-week><Icon name="fortnight" size={16} />Whole week</Link>} label={`Lessons on ${dayWords(day)}`}>
            <Timeline lessons={list} open={lessonOpen} openHref={(l) => todayAt({ ...q, day }, { open: l.session_id === lessonOpen ? undefined : `lesson:${l.session_id}` })} looks={looks} subjectOf={(l) => (l.subject && labels.get(l.subject)) || l.name} classOf={(l) => classWords({ grade: l.class.grade, section: l.class.section, gradeName: names.name(l.class.grade) })} now={flow?.now ?? null} />
          </Section>
          {flow ? <AttendanceStep n={flow.check ? 3 : 2} registers={flow.registers} /> : null}
          {flow ? <ParentsStep n={flow.check ? 4 : 3} tickets={flow.tickets} names={flow.names} now={flow.at} /> : null}
          {flow ? <AssessStep n={flow.check ? 5 : 4} lines={flow.assess} /> : null}
          </div>
        </>
      ) : null}
      {show === "onme" && mine ? <AskOnMe /> : null}
      {show === "onme" && mine ? <OnMe mine={mine} asked={asked} tag={tag as Tag} today={today} me={me.id ?? ""} people={people} events={owned.filter((e) => e.owner_id === me.id && e.state === "planning")} /> : null}
      {show !== "work" ? null : tasks ? <MyBoard lanes={board} q={q} day={day} period={period} f={f} classes={classes} subjects={work?.subjects ?? []} /> : <p className="b-muted" data-unread="tasks">What waits on you could not be read just now.</p>}
      {show === "work" && tasks ? <KnowNote me={me} f={f} subjects={work?.subjects ?? []} /> : null}
    </Screen>
  );
}

/** What the steps of today read, each on its own (a step that fails says so; the others still show). */
async function dayFlow(me: Awaited<ReturnType<typeof requireStaff>>, list: readonly MyLesson[], looks: Looks, gradeName: (g: string) => string) {
  const zone = await schoolZone();
  const [check, registers, tickets, now, rights, labels, subjects] = await Promise.all([myCheckIn(), myRegisters(me.email, await schoolToday(), zone), myOpenTickets(), nowAtSchool(), myRights(), classLabels([...new Set(list.map((l) => l.class.id))]), subjectLabels()]);
  const seen = new Set<string>();
  const assess = list.flatMap((l) => {
    const key = `${l.class.id}:${l.subject ?? l.name}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const look = subjectLook(looks, l.subject);
    const label = labels.get(l.class.id);
    return [{ key, look, subject: (l.subject && subjects.get(l.subject)) || l.name, klass: classWords({ grade: l.class.grade, section: l.class.section, gradeName: gradeName(l.class.grade) }), topic: look === "numeracy" ? "Home assessments this week" : (l.activity?.name ?? l.name), href: look === "numeracy" && label ? `/make/${encodeURIComponent(label)}` : null }];
  });
  const steps: Step[] = [
    ...(check ? [{ id: "step-checkin", label: "Check in", done: !!check.at }] : []),
    { id: "step-day", label: "Lessons", done: !!list.length && list.every((l) => l.state === "done") },
    { id: "step-register", label: "Attendance", done: !!registers?.length && registers.every((r) => r.open === 0) },
    { id: "step-parents", label: "Parents", done: tickets !== null && tickets.length === 0 },
    { id: "step-assess", label: "Assess", done: false },
  ];
  const names = await ticketNames(tickets);
  return { check, registers, tickets, names, now, at: Date.now(), zone, setup: rights.includes("setup"), assess, steps };
}
