import { Card } from "@/components/cards";
import Link from "@/components/link";
import { EntityLink, EntityText } from "@/components/entity-link";
import { notFound, redirect } from "next/navigation";
import { Notice, Panel } from "@/components/parts";
import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import { StatTiles, type Stat } from "@/components/stat-tile";
import { ActionButton, ActionLink } from "@/components/ui/action";
import { ChildTabs, childTab, StateWords, viewHref } from "./tabs";
import { ChildDays, attendanceOf, attendanceThisYear } from "./days";
import { requireStaff } from "@/lib/auth";
import { figure } from "@/lib/figures";
import { NotYours } from "@/components/not-yours";
import { childSection, isMine } from "@/lib/scope";
import { reachOf } from "@/lib/reach";
import { childEvidence, childHeader, childPapers, grades, misconceptionNames, pendingResults, staffList } from "@/lib/queries";
import { childSheets, childSkills, classLatest, firstStep, oncePerSet, repeatedMistakes, summary } from "@/lib/queries-children";
import { ColourKeyLine } from "@/components/colour-key";
import { checkHref, checkLevel, colourRules } from "@/lib/colours";
import { childStates } from "@/lib/states";
import { ChecksPanel, type Check } from "@/components/children/checks";
import { confirmChild, resolveOne } from "../actions";
import { deadline } from "@/lib/deadline";
import { FocusPanel } from "./focus-panel";
import { CHANGED } from "@/components/questions";
import { readDraw } from "@/lib/next-paper";
import { AnswerTable, fmtDate } from "./answers";
import { RepeatedMistakes, TheirPapers } from "./panels";
import { TopicsPanel } from "./topics-panel";
import { childLevels, childTopicPapers } from "@/lib/queries-results";
import { GradeClassPanel } from "./grade-class";
import { reportOf, reportWords } from "@/lib/queries-reports";
import { paperScreensOf } from "@/lib/queries-assessment-extras";
import { answerHref } from "@/lib/assessment-ui";
import { needRight } from "@/lib/rights";
import { ObservationsPanel } from "./observations-panel";
import { AddObservation } from "./observe";
import { FindingsBrief } from "./findings";
import { Section } from "@/components/section";
import { findingsOf, observationAreas, observationsOf } from "@/lib/observations";
import { schoolToday } from "@/lib/school-clock";
import { childName, ChildLinks, ToCheck } from "./child-bar";
import { SeenInClass } from "./seen-in-class";
import { skillsOfChild } from "@/lib/children-picture";
import { Answers } from "@/components/children/answers";
import { CareTab } from "@/components/children/care-tab";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };
const MACHINE = ["correct", "wrong", "blank"];
const FIRST = 3; // a child's first check: as many skills as one paper holds (the maker's lines)

export default async function ChildPage({ params, searchParams }: Props) {
  await needRight("children");
  const me = await requireStaff();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  if (!isMine(await reachOf(me), await deadline(childSection(id)))) return <NotYours what="This child's class" />;
  const q = await searchParams;
  if (q.tab === "reports") redirect(`/growth/${id}/report`); // the tab's own address, as ?tab=learning opens Learning
  const tab = childTab(q.tab);
  const [child, skills, evidence, pending, papers, names, mistakes, sheets, staff, rules, report, g, states, topicPapers, levels, notes, areas, today, days, inClass, attended] = await deadline(Promise.all([
    childHeader(id, me.email),
    childSkills(id),
    childEvidence(id),
    pendingResults(id, me),
    childPapers(id, me),
    misconceptionNames(id),
    repeatedMistakes(id),
    childSheets(id, me),
    staffList(),
    colourRules(),
    reportOf(id),
    grades(),
    childStates(),
    childTopicPapers(id, me),
    childLevels(id),
    // the notes are read under their own right (internal.observation_reader: learning reach); a person who may open the child but not
    // their notes gets the page without "What adults saw" and without "Add a note", never a page that cannot load
    observationsOf(id).catch(() => null),
    observationAreas(),
    schoolToday(),
    attendanceOf(id),
    // a young child's skills are seen in class, not read from papers: Overview leads with those, and says nothing of papers they do not have
    tab === "overview" ? skillsOfChild(id) : [],
    attendanceThisYear(id),
  ]));
  if (!child) notFound();
  // each paper opens its own screen under Assessments; the class, its picture under Children
  const screens = await deadline(paperScreensOf([...new Set([...sheets.map((x) => x.id), ...pending.map((p) => p.paper_id)])], me));

  const machine = pending.filter((p) => MACHINE.includes(p.status));
  const person = pending.filter((p) => !MACHINE.includes(p.status));
  const read = papers.filter((p) => p.n_results > 0);
  // the sentence, the tiles and the panel count the same skills: the ones the child's checked answers reach
  const sets = oncePerSet(skills);
  const shown = sets.filter((s) => s.n_events > 0).map((s) => s.set_state);
  const notYet = sets.filter((s) => s.n_events === 0).length;
  const staffNames = Object.fromEntries(staff.map((x) => [x.email, x.name]));
  // the skills the colours cannot say yet — too few answers, then none at all — each with the check that would place
  // the child (goals/u11-colours-said.yaml); one check a skill, where a rung that tests two skills gave it two lines
  // (code review, 2026-09-30)
  const unplaced = [
    ...skills.filter((s) => s.n_events > 0 && !states.of(s.state).enough),
    ...skills.filter((s) => s.n_events === 0),
  ].filter((s, i, all) => all.findIndex((x) => x.code === s.code) === i);
  const checks: Check[] = unplaced.map((s) => {
    const level = checkLevel(rules, child.band, s.levels);
    return {
      key: s.code,
      skill: s.name,
      who: s.n_events ? `${s.n_events} answer${s.n_events === 1 ? "" : "s"} so far` : "none yet",
      level,
      n: rules.checkSize,
      href: checkHref(child.section, [id], [{ skill: s.code, level, n: rules.checkSize }]),
      none: s.n_events === 0,
    };
  });
  const observed = inClass.some((s) => s.observed);
  const full = childName(child);
  const who = <EntityLink kind="child" id={id}>{full}</EntityLink>;
  const waiting = person.length + machine.length;
  // the strip counts the same skills as the sentence and the topic table: by colour, then those no checked answer has reached
  const byColour = (c: "red" | "amber" | "green" | "grey") => sets.filter((s) => s.n_events > 0 && states.of(s.set_state).colour === c).length;
  const strip: Stat[] = [
    { id: "red", n: byColour("red"), line: states.colours.red.count_words, tone: "wait", marks: figure("skills.needs-help", byColour("red"), id) },
    { id: "amber", n: byColour("amber"), line: states.colours.amber.count_words, tone: "wait" },
    { id: "green", n: byColour("green"), line: states.colours.green.count_words, tone: "ok" },
    ...(byColour("grey") ? [{ id: "grey", n: byColour("grey"), line: states.colours.grey.count_words, tone: "quiet" as const }] : []),
    { id: "not-yet", n: notYet, line: "not assessed yet", tone: "quiet" },
  ];
  const firstCheck = !shown.length && !child.n_events && !pending.length;
  const step = firstCheck ? await firstStepOf() : null;
  async function firstStepOf() {
    const waits = sheets.filter((s) => s.n_results === 0);
    const latest = waits.length ? [] : await deadline(classLatest(child!.section));
    const order = (code: string) => (latest.includes(code) ? latest.indexOf(code) : latest.length);
    const first = [...checks].sort((a, b) => order(a.key) - order(b.key)).slice(0, FIRST);
    return firstStep(child!.first_name, waits, `/children/assessments?child=${id}`, {
      skills: first.map((c) => c.skill),
      n: rules.checkSize,
      href: checkHref(child!.section, [id], first.map((c) => ({ skill: c.key, level: c.level, n: c.n }))),
    });
  }
  const first = step?.action ? (
    <ActionLink kind="make" primary href={step.action.href}>
      {/* one flex item: the button's gap must not open between the name and its "’s" */}
      <span>
        <EntityText text={step.action.words} name={child.first_name} kind="child" id={id} inside />
      </span>
    </ActionLink>
  ) : null;
  // the header's action (Nimish, 10 Dec): the home assessment, its own view of the page; the report card and the parent report are tabs
  const action = (
    <>
      {notes ? <AddObservation child={id} name={child.first_name} areas={areas} today={today} label="Add a note" header primary={!first} /> : null}
      {first}
      {firstCheck ? null : (
        <ActionLink kind="make" href={`/growth/${id}?tab=home`}>
          Home assessment
        </ActionLink>
      )}
      <ChildLinks child={child} present={attended?.pct ?? null} />
    </>
  );

  const notices = (
    <>
      {q.confirmed ? <Notice tone="neem">Signed off {q.confirmed} answers. What their answers show is rebuilt from them.</Notice> : null}
      {q.later ? <Notice tone="terracotta">The school&apos;s system was not answering, so the answers the reader is now trusted on leave the queue at the next check.</Notice> : null}
      {q.paper && /^CS[0-9A-F]{6}$/.test(q.paper) ? <Notice tone="neem">Approved in your name: paper {q.paper}. Print it from its page.</Notice> : null}
      {q.resolved ? <Notice tone="neem">Checked. What their answers show is rebuilt.</Notice> : null}
      {q.changed ? <Notice tone="terracotta">{CHANGED}</Notice> : null}
      {q.error === "resolve" ? <Notice tone="terracotta">Pick right, wrong or blank. Nothing was changed.</Notice> : null}
    </>
  );

  const needsYou = (
    <div id="needs-you" className="grid gap-5">
      {person.length > 0 ? (
        <Panel title="Answers to check" label="Answers to check" aside={`${person.length} answer${person.length === 1 ? "" : "s"} the marker could not check`}>
          <ul className="grid gap-3">
            {person.map((p) => (
              <Card as="li" key={p.id} className="md:grid-cols-[240px_minmax(0,1fr)_auto]">
                {/* What the child wrote, as the photograph shows it: a person checks an answer by looking at it. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/scan/${p.capture_id}/${p.file_page}${p.box?.length === 4 ? `?box=${p.box.join(",")}` : ""}`}
                  alt={`What the child wrote, page ${p.page}`}
                  className="max-h-44 w-full border border-basalt/14 bg-chalk object-contain"
                />
                <div className="min-w-0">
                  <div className="label">
                    {fmtDate(p.date)} · {p.paper} · page {p.page} · question {p.slot}
                  </div>
                  <div className="mt-1 text-body leading-snug">{p.question}</div>
                  <div className="mt-2 flex flex-wrap items-baseline gap-x-2 text-body">
                    <span className="label">child wrote</span>
                    {p.read ? <span className="fact">{p.read}</span> : <span className="text-basalt/45">nothing</span>}
                  </div>
                  {p.working ? <div className="mt-1 text-label text-basalt/62">{p.working}</div> : null}
                  <div className="note mt-1">
                    {p.status === "needs_teacher" ? "Not a number the marker can check — read the work and decide." : "The handwriting could not be read."}
                  </div>
                  <Link href={answerHref(screens.get(p.paper_id) ?? "/children/assessments", p.id)} className="mt-1 inline-block text-label">
                    Open the whole paper
                  </Link>
                </div>
                <form action={resolveOne} className="flex flex-wrap gap-2 self-center">
                  <input type="hidden" name="result_id" value={p.id} />
                  <input type="hidden" name="child_id" value={id} />
                  <button className="btn secondary" name="status" value="correct" type="submit">Right</button>
                  <button className="btn secondary" name="status" value="wrong" type="submit">Wrong</button>
                  <button className="btn secondary" name="status" value="blank" type="submit">Blank</button>
                </form>
              </Card>
            ))}
          </ul>
        </Panel>
      ) : null}

      {machine.length > 0 ? (
        <Panel title="Marked, waiting to be signed off" label="Answers to sign off" aside={`${machine.length} answers`}>
          <AnswerTable rows={machine} names={names} signedOff={false} />
          <form action={confirmChild} className="mt-4">
            <input type="hidden" name="child_id" value={id} />
            <ActionButton kind="sign">
              Sign off {machine.length} {machine.length === 1 ? "answer" : "answers"} as {me.name}
            </ActionButton>
            <p className="note mt-2">
              Signing off records each answer as evidence in your name and rebuilds the ladder. Evidence is never edited afterwards; a correction
              is a new row.
            </p>
          </form>
        </Panel>
      ) : null}
    </div>
  );

  // Overview's second question after "where is the child in their work": what the adults around them saw (ADR 0240's findings, the most
  // urgent first); the notes themselves and every next step are on Notes
  const found = findingsOf(notes ?? []).filter((f) => f.kind !== "early").slice(0, 3);
  const adultsSaw = notes?.length ? (
    <Section
      title="What adults saw"
      count={notes.length}
      why={`From ${notes.length} ${notes.length === 1 ? "note" : "notes"}. A pattern needs 3 notes on 2 days.`}
      aside={<Link href={viewHref(id, "notes")}>Every note</Link>}
      label="What adults saw"
    >
      {found.length ? <FindingsBrief name={child.first_name} found={found} areas={areas} /> : <p>Nothing repeats yet: a pattern needs 3 notes on 2 days.</p>}
    </Section>
  ) : null;
  // To check is a banner on every view (it was a tab)
  const banner = tab === "tocheck" ? null : <ToCheck id={id} name={child.first_name} waiting={waiting} />;

  const body =
    tab === "home" ? (
      <div className="max-w-5xl">{firstCheck ? <EmptyState>{child.first_name} has no checked answers yet, so there is nothing to build a home assessment from.</EmptyState> : <FocusPanel childId={id} name={child.first_name} staff={staffNames} draw={readDraw(q.draw)} />}</div>
    ) : tab === "tocheck" ? (
      waiting ? needsYou : <EmptyState>No answer is waiting for you.</EmptyState>
    ) : tab === "checks" ? (
      <div className="grid max-w-5xl gap-5">
        <ChecksPanel title={`Checks that would place ${child.first_name}`} unanswered="not assessed yet" checks={checks} />
        <ColourKeyLine rules={rules} states={states} />
      </div>
    ) : tab === "papers" ? (
      <div className="grid gap-[var(--space-4)]">
        <div className="max-w-4xl">
          <TheirPapers childId={id} sheets={sheets} screens={screens} failed={papers.length - read.length} staff={staffNames} />
        </div>
        <Section title="Answers" label="Answers" why="Every answer an educator signed off, newest first. Nothing here changes a mark.">
          <Answers
            rows={evidence}
            names={names}
            skills={Object.fromEntries(skills.flatMap((s) => (s.skill_code ? [[s.skill_code, s.skill_name ?? s.name]] : [])))}
            page={Math.max(1, Number.parseInt(q.answers ?? "1", 10) || 1)}
            href={(n) => `/growth/${id}?tab=papers&answers=${n}`}
          />
        </Section>
      </div>
    ) : tab === "care" ? (
      // what the parents wrote in the joining form (ADR 0234), each part as this person's rights reach it: read, and the read logged, only when
      // this view is opened
      <Section title="Care and emergency" label="Care and emergency" why="What the parents wrote in the onboarding form. Each time it is opened is recorded.">
        <CareTab child={id} first={child.first_name} actor={me.email} />
      </Section>
    ) : tab === "notes" ? (
      <ObservationsPanel id={id} name={child.first_name} show={q.show} />
    ) : tab === "attendance" ? (
      <ChildDays days={days} year={attended} childId={id} />
    ) : tab === "class" ? (
      <div className="max-w-3xl">
        <GradeClassPanel me={me} child={child} q={q} staff={staffNames} />
      </div>
    ) : (
      // Learning: one sentence, one strip of counts, one topic table (a topic opens beside it), then only what repeats
      <div className="grid gap-[var(--space-4)]">
        {observed ? <SeenInClass id={id} name={full} skills={inClass} skill={q.skill} /> : null}
        {observed && firstCheck ? null : (
          <p data-testid="summary" className="max-w-4xl text-body leading-snug">
            <EntityText text={step ? step.said : summary(child.first_name, shown, notYet, states)} name={child.first_name} kind="child" id={id} />
            {waiting ? (
              <>
                {" "}
                <Link href={`/growth/${id}?tab=tocheck`}>
                  {waiting} {waiting === 1 ? "answer" : "answers"} waiting to be checked: results may change.
                </Link>
              </>
            ) : null}
          </p>
        )}
        {firstCheck ? null : (
          <div className="flex flex-wrap items-center gap-[var(--space-3)]">
            <StatTiles label="Skills by where they stand" stats={strip} />
            <StateWords />
            {child.class_id ? <Link href={`/children/${child.class_id}?view=matrix`} className="text-[length:var(--text-label)]">Against every skill</Link> : null}
          </div>
        )}
        {firstCheck ? null : <TopicsPanel id={id} name={child.first_name} open={q.topic} skills={skills} answers={evidence} names={names} mistakes={mistakes} papers={topicPapers} levels={levels} states={states} />}
        {mistakes.length ? <RepeatedMistakes rows={mistakes} opens={new Set(evidence.map((e) => `${e.rung_code}|${e.skill_code}`))} /> : null}
        {adultsSaw}
      </div>
    );

  return (
    <Screen
      stage={`${child.section} · Sr. No. ${child.roll_no}`}
      title={full}
      heading={who}
      purpose="What this child has shown, where they are now and what comes next."
      lead={`Works at ${g.name(child.band)}`}
      action={action}
      next={null}
    >
      <ChildTabs id={id} current={tab} counts={{ checks: checks.length, papers: sheets.length }} says={{ parent: reportWords(report).short }} />
      {banner}
      {notices}
      {body}
    </Screen>
  );
}
