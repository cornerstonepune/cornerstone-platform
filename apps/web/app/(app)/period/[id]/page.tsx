import { notFound, redirect } from "next/navigation";
import { Card } from "@/components/cards";
import Link from "@/components/link";
import { Details } from "@/components/details";
import { DetailPanel } from "@/components/detail-panel";
import { LastTimePart, MaterialsPart, RecordNote, OutcomePart, Part, RubricRows, StepsPart, WatchPart } from "@/components/lesson-panel";
import { EmptyState } from "@/components/empty-state";
import { PeekChip, PeekHost } from "@/components/peek-names";
import { Rail, Screen, type Edge } from "@/components/app-frame";
import { outcomeWords } from "@/components/outcome-states";
import { StackBar } from "@/components/stack-bar";
import { MachineMark } from "@/components/origin";
import { levelState } from "@/lib/state-scale";
import { dayWords } from "@/lib/today";
import { requireStaff } from "@/lib/auth";
import { openTo } from "@/lib/educator/data";
import { lessonView } from "@/lib/lesson-view";
import { isDay } from "@/lib/educator/period";
import { ChildLevels, type Child } from "./child-levels";
import { AddPhoto, TypeMarks } from "./record";
import { RecordHistory } from "./record-history";
import { Recorder } from "../../voice/record/recorder";
import { myVoice } from "@/lib/voice";
import { ChooseActivity } from "./choose-activity";
import { LessonForm } from "./lesson-form";
import { HowItWent } from "./how-it-went";
import { myLessonFeedback, mayTellHow } from "@/lib/loops";
import { mayRead, sessionAt, sessionOf, slotOf } from "@/lib/period";
import { schoolToday } from "@/lib/school-clock";
import { screenHref } from "@/lib/built";
import { classWords } from "@/lib/voice-types";
import { needRight } from "@/lib/rights";

// The lesson (page charter B4, CP-49): on the left the class as a grid of child cards, marked child by child against the activity's rubric;
// on the right the activity in tabs, Activity · Rubric · Materials · History. A lesson with no activity says so and the coordinator chooses
// one; a fixed part of the day has nothing to record. It opens exactly when the timetable is open to the person (as the page it replaced
// did); a voice note needs voice notes on and the class to be hers. Recording happens here (Part C, "Record: merge into B4"): the voice
// note's Record, Stop, Send is the page's action, with Type the marks and Add a photo under the lesson's links, each carrying this
// lesson; the old /record address answers 308 to this page (or to Today, with no lesson named: next.config.ts).
// Its address is a lesson's (a session), or a period's with `?class=&day=`, which is the lesson if there is one and a read-only "no
// lesson here" page if there is none: opening a page never makes a lesson.
const UUID = /^[0-9a-f-]{36}$/;

export default async function Period({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ class?: string; day?: string }> }) {
  await needRight("today");
  const [{ id }, q] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  if (q.day !== undefined && !isDay(q.day)) notFound();
  const me = await requireStaff();
  await openTo(me);
  const s = await sessionOf(id);
  if (!s) {
    if (!q.class || !UUID.test(q.class)) notFound();
    const at = await sessionAt(q.class, q.day ?? (await schoolToday()), id);
    if (at) redirect(`/period/${at}`);
    const slot = await slotOf(q.class, id);
    if (!slot || !(await mayRead(me, slot.section))) notFound();
    const coordinates = me.role === "coordinator" || me.role === "admin";
    return (
      <Screen stage={`Period · ${slot.starts_at} · ${classWords(slot)}`} title="No lesson here" purpose="Nothing is planned in this period on this day. It may have been moved away on purpose." action={<Link href="/my-day" className="btn secondary">Back to My day</Link>} next={{ href: `/timetable?view=day&class=${q.class}${q.day ? `&day=${q.day}` : ""}`, label: "The day" }}>
        <EmptyState next={coordinates ? { href: "/timetable", label: "Open the Timetable" } : undefined}>No lesson here.</EmptyState>
      </Screen>
    );
  }
  const v = await lessonView(me, id, true);
  if (!v) notFound();
  const { a, klass, mine, coordinator, full, offers, rolls, roster, levels: read, last, named, period, planner, objective } = v;
  // recording needs its own switch on top of the voice notes' (D-065): without it only typing is offered, as the main action
  const recording = a && mine ? ((await myVoice(me))?.recording ?? false) : false;
  const day = `/timetable?view=day&class=${s.class_id}&day=${s.day}`;
  // "How did it go?" (ADR 0274): who taught it, or a coordinator, once the lesson's day has come
  const asks = s.kind !== "fixed" && s.day <= (await schoolToday()) && (mine || coordinator || (await mayTellHow(me.id, id)));
  const said = asks ? await myLessonFeedback(me.id, id) : null;
  // the activity's curriculum page is the coordinator's (page charter B4: an educator never lands on it from a lesson); it returns to this day (its `back`)
  const open = a && coordinator ? `${screenHref("activity", { code: a.code }) ?? `/setup/activities/${encodeURIComponent(a.code)}`}?back=${encodeURIComponent(day)}` : null;
  // where this lesson leads when it has no activity to show on the right, with the addresses that exist
  const edges: Edge[] = [
    { screen: "timetable", href: day, label: "The day", icon: "fortnight" as const, line: "its place in the timetable" },
    { screen: "picture", href: `/children/${s.class_id}`, label: "The class", icon: "class" as const, line: "every child on every skill" },
  ];
  const levels = full?.levels ?? [];
  // the cards: Sr. No. and first name (only the names the person may see; a child they may not is a number alone)
  const kids: Child[] = (read?.roll ?? []).map(({ child_id, sr_no }) => {
    const roll = String(sr_no);
    return { roll, id: child_id, first: roster?.[roll]?.first ?? "", initials: roster?.[roll]?.initials ?? "" };
  });
  const panel = a ? (
    <DetailPanel
      inline
      summary={{ title: "", stats: [] }}
      open={{
        key: `lesson:${id}`,
        kind: "activity",
        title: a.name,
        mark: a.origin === "machine" ? <MachineMark /> : undefined,
        line: [full?.group, klass].filter(Boolean).join(" · "),
        tabs: [
          {
            key: "activity",
            label: "Activity",
            body: (
              <>
                <OutcomePart v={v} />
                <StepsPart v={v} />
                <Part title="Lay out" icon="materials">
                  <MaterialsPart v={v} />
                </Part>
                <WatchPart v={v} />
                <Part title="Connects to" icon="skill">
                  <div className="b-aties" data-part="objectives">
                    <div>
                      <h3 className="b-aties-h">Objectives</h3>
                      {full?.objectives.length ? <ul className="b-alist">{full.objectives.map((o) => <li key={o}>{o}</li>)}</ul> : <p className="b-muted">None written for this activity.</p>}
                    </div>
                    <div>
                      <h3 className="b-aties-h">Skills</h3>
                      {full?.skills.length ? <ul className="b-achips" data-kind="skill">{full.skills.map((k) => <li key={k}><span>{k}</span></li>)}</ul> : <p className="b-muted">None linked to this activity.</p>}
                    </div>
                  </div>
                </Part>
                {planner.length ? (
                  <Part title="The planner's lines" icon="note">
                    <ul className="list-disc pl-[var(--space-4)]" data-part="planner">
                      {planner.map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                    </ul>
                  </Part>
                ) : null}
              </>
            ),
          },
          { key: "rubric", label: "Rubric", body: <Part title="How to mark" icon="checklist"><RubricRows levels={levels} /><RecordNote v={v} /></Part> },
          { key: "materials", label: "Materials", body: <MaterialsPart v={v} /> },
          {
            key: "history",
            label: "History",
            body: (
              <>
              {read?.last ? (
                <Part title={`Last time this class did it, ${dayWords(read.last.day)}`}>
                  <div data-level-history>
                    <StackBar
                      parts={[
                        ...[0, 1, 2, 3].map((n) => ({ state: levelState(n, 4), n: read.last!.counts[String(n) as "0"] ?? 0, words: `Level ${n}${levels[n] ? `: ${levels[n]}` : ""}` })),
                        { state: "notSeenYet" as const, n: (read.last.counts.absent ?? 0) + (read.last.counts.not_willing ?? 0), words: "Absent or not willing" },
                      ]}
                    />
                  </div>
                </Part>
              ) : (
              <LastTimePart
                v={v}
                after={
                  last?.named.some((n) => n.children.length) ? (
                    <>
                      {last.named.map((n) =>
                        n.children.length ? (
                          <div key={n.outcome} className="grid gap-1" data-named={n.outcome}>
                            <span className="text-[length:var(--text-label)] text-[var(--ink-muted)]">{outcomeWords(n.outcome)}</span>
                            <ul className="b-nchips">
                              {n.children.flatMap((cid) => (named[cid] ? [<li key={cid}><PeekChip kid={{ ...named[cid], href: `/children/${named[cid].classId}/${Number(named[cid].no)}`, classId: named[cid].classId, roll: String(Number(named[cid].no)) }} /></li>] : []))}
                            </ul>
                          </div>
                        ) : null,
                      )}
                      <span className="b-caption">Sr. No. only. Tap one to see that child&apos;s recent history.</span>
                    </>
                  ) : null
                }
              />
              )}
              {mine ? <RecordHistory me={me} classId={s.class_id} activity={a.code} day={s.day} /> : null}
              </>
            ),
          },
        ],
      }}
    />
  ) : null;
  return (
    <PeekHost>
      <Screen
        stage={`Period · ${s.starts_at}${s.ends_at ? `–${s.ends_at}` : ""} · ${klass}${period?.name || s.subject ? ` · ${period?.name || s.subject}` : ""}`}
        title={a?.name ?? (s.text || "A fixed part of the day")}
        purpose={objective?.text ? objective.text.slice(0, 140) : full?.outcome ? full.outcome.slice(0, 140) : a ? "What this activity is for is not written yet." : s.kind === "fixed" ? "A fixed part of the day." : "No activity for this lesson yet."}
        action={
          a && mine && recording ? (
            <Recorder classId={s.class_id} sessionId={id} say="Say what happened and who, by Sr. number." opens="/notes" typed={<TypeMarks classId={s.class_id} sessionId={id} main />} />
          ) : a && mine ? (
            <TypeMarks classId={s.class_id} sessionId={id} main />
          ) : (
            <Link href="/my-day" className="btn secondary">
              Back to My day
            </Link>
          )
        }
        next={{ href: day, label: "Today" }}
        panel={panel}
        rail={panel ? undefined : <Rail edges={edges} />}
      >
        <p className="mb-4" data-part="school-words">
          {s.text}
        </p>
        {asks ? (
          <div className="mb-5">
            <HowItWent sessionId={id} saved={said} />
          </div>
        ) : null}
        {a ? (
          <>
            <nav className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 [&>a]:inline-flex [&>a]:min-h-[var(--tap)] [&>a]:items-center" aria-label="This lesson">
              {/* the site's Link, as every other: a page change, not a reload that streams the activity's page in again */}
              {open ? (
                <Link href={open} data-open-activity>
                  Open the activity
                </Link>
              ) : null}
              <Link href={`/children/${s.class_id}`}>The class</Link>
            </nav>
            {mine ? (
              <section className="mb-5 grid max-w-xl gap-2" aria-label="Record this lesson" data-record-lesson>
                {recording ? <TypeMarks classId={s.class_id} sessionId={id} /> : null}
                <AddPhoto classId={s.class_id} sessionId={id} />
                <p className="b-caption" data-kept>
                  Recordings and transcripts are cleared after 48 hours.
                </p>
              </section>
            ) : null}
            {kids.length ? (
              <ChildLevels sessionId={id} classId={s.class_id} day={s.day} klass={klass} kids={kids} levels={levels.length ? levels : ["", "", "", ""]} saved={read?.marks ?? []} />
            ) : (
              <p className="text-[var(--ink-muted)]" data-no-roll>
                No child is on this class&apos;s roll for this day.
              </p>
            )}
            <div className="mt-4 grid gap-2">
              {mine && rolls.length ? (
                // the class form of CP-40 (as expected, above, below): kept beside the grid until the levels are saved by the engine (CP-49)
                <Details summary="Mark against the expected level">
                  <div data-part="lesson-form">
                    <LessonForm rolls={rolls} roster={roster} levels={levels.length ? levels : ["", "", "", ""]} klass={klass} sessionId={id} classId={s.class_id} day={s.day} />
                  </div>
                </Details>
              ) : null}
              {coordinator && offers ? (
                <Details summary="Choose another activity" id="choose">
                  <ChooseActivity sessionId={id} offers={offers.activities} current={offers.activity_code} kind={offers.label} />
                </Details>
              ) : null}
            </div>
          </>
        ) : s.kind === "fixed" ? (
          <EmptyState next={{ href: "/my-day", label: "Today" }}>Nothing to record here.</EmptyState>
        ) : (
          <section className="grid gap-3" aria-label="No activity for this lesson yet" data-no-activity>
            <Card as="p" tone="dashed" className="max-w-[62ch]">
              No activity for this lesson yet.{offers?.label ? ` It is a ${offers.label} lesson.` : ""} Nothing can be marked against it until one is chosen.
            </Card>
            {coordinator && offers ? <ChooseActivity sessionId={id} offers={offers.activities} current={offers.activity_code} kind={offers.label} /> : coordinator ? null : <p className="text-[length:var(--text-label)] text-[var(--ink-muted)]">The coordinator chooses a lesson&apos;s activity.</p>}
          </section>
        )}
      </Screen>
    </PeekHost>
  );
}
