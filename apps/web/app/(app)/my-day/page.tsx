import { redirect } from "next/navigation";
import { Screen } from "@/components/app-frame";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { Section } from "@/components/section";
import { TaughtNotice } from "@/components/taught-notice";
import { requireStaff } from "@/lib/auth";
import { myCheckIn, schoolDayToday } from "@/lib/checkin";
import { myOpenTickets, myRegisters, ticketNames } from "@/lib/day-flow";
import { isDay } from "@/lib/educator/period";
import { moneyAccess } from "@/lib/money-access";
import { addDays, dateWords, weekOf } from "@/lib/my-day";
import { finishedIn } from "@/lib/my-day-done";
import { observationAreas } from "@/lib/observations";
import { homeFor } from "@/lib/page-rights";
import { grades } from "@/lib/queries";
import { myRights, requireRight } from "@/lib/rights";
import { nowAtSchool, schoolToday, schoolZone } from "@/lib/school-clock";
import { subjectLooks } from "@/lib/subject-looks";
import { saidClass } from "@/lib/ticket-words";
import { firstOpenClash } from "@/lib/timetable-ui";
import { subjectLabels } from "@/lib/timetable-grid";
import { dayWords } from "@/lib/today";
import { myLessons, schoolCounts, schoolVersion, type MyLesson } from "@/lib/today-data";
import { DOORS, open as door } from "@/lib/today-doors";
import { periodNumbers, reachable, supportOf } from "@/lib/today-educator";
import { waiting, type Wait } from "@/lib/today-school";
import { myWork, narrowTasks, waitingRows, workFilters, WORK_GROUPS } from "@/lib/today-waiting";
import { KINDS } from "@/lib/todo";
import { myVoice, voiceOn } from "@/lib/voice";
import { classWords } from "@/lib/voice-types";
import { events as workEvents, onMe, staffNames, tasks as workTasks } from "@/lib/work";
import { familiesAsking } from "../setup/families/data";
import { bookingWords, waitsOf } from "../setup/families/waits";
import { formStatus } from "@/lib/joining-form";
import { PhoneCard } from "../work/phone-card";
import { AskOnMe } from "./ask-on-me";
import { Timeline } from "./day-flow";
import { lessonPanel } from "./my-day-lessons";
import { DaySwitch } from "./my-day-switch";
import { askedNeeds, claimNeeds, doneNeeds, eventNeeds, familyNeeds, inOrder, jobNeeds, registerNeeds, schoolNeeds, tagOf, ticketNeeds, underTag, workNeeds, type Need } from "./needs";
import { NeedsList } from "./needs-list";
import { NoteButton } from "./note-button";
import { AddJob } from "./on-me-form";
import { CheckInRow, MyClass } from "./today";
import { todayAt, workPanel } from "./waiting-work";

// My day (CP-69; ADR 0339): one list of what needs the person, late first, each thing one line with its one next step. Someone who teaches has the day's lessons above
// it. No tabs: what Today, My jobs and Waiting on you each showed a part of is this list, and a tag cuts it. Another day (`?day=`) is that day's lessons alone. The
// tag, the class and what is open on the right are in the address, so a link says what it shows.
type Q = Record<string, string | undefined>;
type Registers = ReturnType<typeof myRegisters>;

export default async function MyDay({ searchParams }: { searchParams: Promise<Q> }) {
  const me = await requireStaff();
  // a person without My day (the Office) lands on their own first line, never on a refusal (ADR 0198)
  if (!(await requireRight("today"))) redirect(homeFor(await myRights()));
  const q = await searchParams;
  const [rights, today, school, zone] = await Promise.all([myRights(), schoolToday(), schoolVersion(me), schoolZone()]);
  // a day in the address that is not a date is no day: the page opens on today rather than on "not found"
  const day = isDay(q.day) ? q.day : today;
  const opened = parseOpen(q.open);
  const lessonOpen = opened?.kind === "lesson" ? opened.id : null;
  const work = rights.includes("work");
  const registers = day === today ? myRegisters(me.email, today, zone) : Promise.resolve([]);
  const [read, list, people, notesOpen] = await Promise.all([
    dayOf(me, day, today, registers),
    day === today ? needsOf(me, q, { rights, today, school, zone, registers }) : null,
    work ? staffNames().catch(() => []) : [],
    // Notes only where its page opens for this person (as notes/page.tsx decides): a coordinator while voice notes are on, an educator with a voice class or a note of hers
    me.role === "coordinator" ? voiceOn() : myVoice(me).then(Boolean, () => false),
  ]);
  const { lessons, check, kids, support, areas } = read;
  const held = lessons.ok ? lessons.value.lessons : [];
  // a leader sees every class's lessons on the Timetable; here only when a link names a day or a lesson
  const teaches = lessons.ok ? lessons.value.scope === "mine" : !school;
  const panel = list?.row
    ? workPanel(list.row, { q, tab: q.tab, page: Math.max(1, Number(q.page) || 1), closeHref: todayAt(q) })
    : await lessonPanel(me, held, lessonOpen, todayAt(q, { day: day === today ? undefined : day }));
  return (
    <Screen
      stage=""
      title="My day"
      purpose=""
      action={
        <>
          {kids.length && areas.length && rights.includes("children") ? <NoteButton kids={kids} areas={areas} today={today} /> : null}
          {work ? <AddJob people={people} me={me.id ?? ""} /> : null}
        </>
      }
      next={null}
      panel={<DetailPanel open={panel} summary={{ title: "My day", stats: [] }} />}
    >
      <div className="b-today" data-today="">
        <TaughtNotice q={q} />
        {check && day === today ? <div data-step-part="checkin"><CheckInRow check={check} zone={zone} mayNameWifi={rights.includes("setup")} firstName={me.name.split(" ")[0] ?? ""} /></div> : null}
        {teaches || q.day || lessonOpen ? <Lessons q={q} day={day} today={today} open={lessonOpen} read={read} /> : null}
        {list ? <NeedsList {...list.shown} aside={notesOpen ? <Link href="/notes">Notes</Link> : undefined} /> : null}
        {day === today ? <MyClass registers={read.registers} support={support} /> : null}
        {work ? <><AskOnMe /><PhoneCard /></> : null}
      </div>
    </Screen>
  );
}

/** The chosen day's lessons, and for today the person's check-in and class. Each part that cannot be read leaves the others standing. */
async function dayOf(me: Awaited<ReturnType<typeof requireStaff>>, day: string, today: string, registersRead: Registers) {
  const now = day === today;
  const [lessons, looks, names, labels, clock, check, registers, areas] = await Promise.all([
    myLessons(me, day), subjectLooks(), grades(), subjectLabels(), now ? nowAtSchool() : null, now ? myCheckIn() : null, registersRead, now ? observationAreas().catch(() => []) : [],
  ]);
  const onRegister = (registers ?? []).flatMap((r) => r.kids.filter((k) => k.name).map((k) => ({ id: k.id, name: k.name, klass: r.name })));
  const may = await reachable(onRegister.map((k) => k.id));
  const kids = onRegister.filter((k) => may.has(k.id));
  const [support, periods] = await Promise.all([supportOf(kids.map((k) => k.id), today), periodNumbers([...new Set((lessons.ok ? lessons.value.lessons : []).map((l) => l.period_id))])]);
  return { lessons, looks, names, labels, clock, check, registers, areas, kids, support, periods };
}

/** The day's lessons, each with its plan and its record, and the switch to another day. */
function Lessons({ q, day, today, open, read }: { q: Q; day: string; today: string; open: string | null; read: Awaited<ReturnType<typeof dayOf>> }) {
  const { lessons, looks, names, labels, clock, periods } = read;
  const at = (change: Q) => todayAt(q, { open: undefined, ...change });
  const to = (d: string) => at({ day: d === today ? undefined : d });
  const change = <DaySwitch words={dateWords(day)} prev={to(addDays(day, -1))} next={to(addDays(day, 1))} today={at({ day: undefined })} isToday={day === today} at={at({ day: undefined })} day={day} />;
  const aside = <><Link href="/timetable" data-whole-week>Whole week</Link>{change}</>;
  const list = lessons.ok ? lessons.value.lessons : [];
  return (
    <Section id="step-day" title="Lessons" count={list.length || undefined} why={lessons.ok && !list.length && lessons.value.note ? <>{lessons.value.note}</> : undefined} aside={aside} label={`Lessons on ${dayWords(day)}`}>
      {lessons.ok ? (
        <Timeline
          lessons={list}
          open={open}
          openHref={(l) => todayAt(q, { open: l.session_id === open ? undefined : `lesson:${l.session_id}` })}
          looks={looks}
          subjectOf={(l: MyLesson) => (l.subject && labels.get(l.subject)) || l.name}
          classOf={(l: MyLesson) => classWords({ grade: l.class.grade, section: l.class.section, gradeName: names.name(l.class.grade) })}
          now={clock}
          periods={periods}
        />
      ) : (
        <EmptyState>{lessons.down ? `Your lessons could not be read just now. ${lessons.words}` : lessons.words}</EmptyState>
      )}
    </Section>
  );
}

/** Everything that needs the person now, as one list, and what the address shows of it. */
async function needsOf(me: Awaited<ReturnType<typeof requireStaff>>, q: Q, { rights, today, school, zone, registers: registersRead }: { rights: readonly string[]; today: string; school: boolean; zone: string; registers: Registers }) {
  const tag = tagOf(q);
  const has = (r: string) => rights.includes(r);
  const [work, counts, { tickets, names }, registers, open, mine, events, money, families, asked, done] = await Promise.all([
    myWork(me),
    school ? schoolCounts(me) : null,
    myOpenTickets().then(async (t) => ({ tickets: t, names: await ticketNames(t) })),
    registersRead,
    schoolDayToday().catch(() => true),
    has("work") ? onMe().catch(() => null) : [],
    has("work") ? workEvents().catch(() => []) : [],
    // a founder's only: staff claims are one press from here (ADR 0322)
    has("finance") ? moneyAccess(me) : null,
    has("families") ? familyWaits(rights, today).catch(() => null) : { lines: [], month: "" },
    tag === "asked" && has("work") ? workTasks("asked").catch(() => null) : null,
    tag === "done" ? finishedIn(me, weekOf(today), school).catch(() => []) : [],
  ]);
  // a class as its chip says it ("Grade 2 Gurukul") or as the record names it ("G2 Gurukul"): the same class
  const klass = q.class ? saidClass(q.class).label : undefined;
  const { f } = workFilters({ ...q, class: work?.tasks.flatMap((t) => t.sections).find((s) => saidClass(s).label === klass) }, work?.tasks ?? [], work?.subjects ?? []);
  // a filter an older address carries narrows the work of classes alone, and says so beside the tags
  const narrowed = !!(f.subject || f.group || f.kind);
  const tasks = narrowTasks(work?.tasks ?? [], f);
  const schoolRows = counts?.ok ? waiting(counts.value) : [];
  // the clash line opens the timetable on the class and fortnight of the first clash, read only when there is one
  const clashAt = schoolRows.some((w) => w.key === "clash") ? await firstOpenClash(today).catch(() => null) : null;
  const draftAt = counts?.ok ? counts.value.drafts.rows[0]?.fortnight : undefined;
  const doorOf = (w: Wait) => door(w.key === "clash" ? DOORS.moves(clashAt ?? undefined) : w.key === "draft" ? DOORS.draft(draftAt) : w.key === "late" ? DOORS.notes() : w.key === "undone" ? DOORS.staff() : DOORS.materials());
  const all = inOrder([
    ...registerNeeds(open ? registers : [], today),
    ...ticketNeeds(tickets, names, Date.now(), today, zone),
    ...jobNeeds(mine, today),
    ...familyNeeds(families?.lines ?? [], today, families?.month ?? ""),
    ...workNeeds(tasks, school, (key) => todayAt(q, { open: `wait:${key}` })),
    ...schoolNeeds(schoolRows, doorOf),
    ...claimNeeds(money?.counts ?? null),
    ...eventNeeds(events, me.id ?? "", today),
  ]).filter((n) => !narrowed || n.attrs?.["data-card-kind"]);
  const said = (n: Need) => n.classes.map((c) => saidClass(c).label);
  const classes = [...new Set([...all, ...workNeeds(work?.tasks ?? [], false, () => "")].flatMap(said))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  // a class nothing waits for narrows nothing
  const cls = classes.find((c) => c === klass);
  const needs = cls ? all.filter((n) => said(n).includes(cls)) : all;
  const rows = tag === "asked" ? inOrder(askedNeeds(asked, today)) : tag === "done" ? doneNeeds(done) : underTag(needs, tag);
  // what the address opens on the right: a line's own work, or a whole group of it (`wait:group-answers`: the links in lib/todo.ts, old bookmarks)
  const opened = parseOpen(q.open);
  const row = opened?.kind === "wait" ? (needs.find((n) => n.key === opened.id)?.row ?? waitingRows([], () => null, tasks).find((r) => r.key === opened.id)) : undefined;
  const group = f.group && WORK_GROUPS.find((g) => g.key === f.group);
  const subject = work?.subjects.find((s) => s.code === f.subject);
  return {
    row,
    shown: {
      needs, tag, rows, classes, cls,
      may: has("work") ? (["asked", "done"] as const) : (["done"] as const),
      more: [
        ...(group ? [{ name: "group", label: "What", value: group.key, words: group.title }] : []),
        ...(f.kind ? [{ name: "kind", label: "What", value: f.kind, words: KINDS[f.kind].what }] : []),
        ...(subject ? [{ name: "subject", label: "Subject", value: subject.code, words: subject.label }] : []),
      ],
      keep: {},
      unread: [
        ...(registers === null ? ["attendance"] : []), ...(tickets === null ? ["parents' messages"] : []), ...(mine === null ? ["your jobs"] : []), ...(families === null ? ["families"] : []),
        ...(work === null ? ["class work"] : []), ...(counts && !counts.ok && counts.down ? ["the school's counts"] : []),
      ],
    },
  };
}

/** What waits with each family, by the one rule the list of families uses (`waitsOf`). */
async function familyWaits(rights: readonly string[], today: string) {
  const [lines, forms, month] = await Promise.all([familiesAsking(), formStatus(), bookingWords()]);
  const waits = await waitsOf(lines, { rights, today, forms });
  return { lines: lines.map((f) => ({ id: f.id, name: f.name, waits: waits.get(f.id) ?? [] })), month };
}
