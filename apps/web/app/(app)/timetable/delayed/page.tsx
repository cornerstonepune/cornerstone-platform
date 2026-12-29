import { Screen } from "@/components/app-frame";
import { DataTable } from "@/components/data-table";
import { Details } from "@/components/details";
import { EmptyState } from "@/components/empty-state";
import { Tip } from "@/components/tip";
import { FilterBar } from "@/components/filter-bar";
import Link from "@/components/link";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { weekOrNull } from "@/lib/educator/data";
import { freePlaces, ledger, notTaught, weekPlaced, type Late, type Place } from "@/lib/delayed";
import { mondayOf, shortDate } from "@/lib/educator/clock";
import { classesOf, fortnightAt, isCoordinator } from "@/lib/timetable-ui";
import type { Column } from "@/lib/ux-rules";
import { schoolToday } from "@/lib/voice-page";
import { dateWords } from "@/lib/week";
import "../timetable.css";
import { TtError } from "../tt-error";
import { needRight } from "@/lib/rights";

type Props = { searchParams: Promise<Record<string, string | undefined>> };
const HERE = "/timetable/delayed";
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const week = (d: string | undefined, fallback: string) => mondayOf(d && ISO.test(d) ? d : fallback);
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
// a period named by its own times ("09:40 - 10:00") is not given its start time again
const periodWords = (startsAt: string, label: string) => (label.includes(startsAt) ? label : `${startsAt} ${label}`);
const placeWords = (p: Place) => `${shortDate(p.day)} · ${periodWords(p.starts_at, p.label)}`;
const CAP = 15; // the rows shown before "Show all": the page stays under 2.5 screens, and 4 on a phone (ADR 0213 P6)

// Delayed lessons (CP-59; Nimish, 16 Nov 2026): the lessons of a class and week that went by without being taught, each with a tick box;
// a coming week to put them in, each ticked lesson given a free place there (the first free places, in order, until she changes one);
// one Move for all that are ticked. What moved, what changed and what was not taught are the week's ledger beneath. The engine decides
// every move and says why when it refuses (`/timetable/delayed`): a place taken, a lesson taught, a holiday; one refusal moves none.
export default async function DelayedPage({ searchParams }: Props) {
  await needRight("timetable");
  const me = await requireStaff();
  const q = await searchParams;
  const today = await schoolToday();
  // a coordinator reaches any class; an educator her own (the classes the engine gives her week), and never another's (Nimish, 16 Nov 2026)
  const coordinator = await isCoordinator();
  const mine = coordinator ? null : await weekOrNull(me, { week_of: today });
  if (!coordinator && !mine) return <NotYours what="Moving delayed lessons" />;
  const here = coordinator ? await fortnightAt(today, q.class) : null;
  const all = coordinator ? (here ? await classesOf(here) : []) : mine!.classes.map((c) => ({ id: c.id, grade: c.grade, section: c.section, lessons: 1 }));
  const classId = all.find((c) => c.id === q.class)?.id ?? (all.find((c) => c.lessons > 0) ?? all[0])?.id;
  const from = week(q.week, plus(mondayOf(today), -7)); // opens on last week: the lessons just gone by
  const to = week(q.to, plus(mondayOf(today), 7));
  const klass = all.find((c) => c.id === classId);
  const keep = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ class: classId, week: from, to, ...extra })) if (v) p.set(k, v);
    return `${HERE}?${p}`;
  };
  if (!classId || !klass) {
    return (
      <Screen stage="" title="Delayed lessons" purpose="Lessons not taught, moved to a coming week.">
        <EmptyState>No class has lessons in this fortnight.</EmptyState>
      </Screen>
    );
  }
  const [late, placed, free, book] = await Promise.all([notTaught(classId, from, today), weekPlaced(classId, to), freePlaces(classId, to, today), ledger(classId, from)]);
  const proposed = new Map(late.map((l, i) => [l.id, free[i]]));
  // the not-taught lessons by day: tags with counts over the one list, which shows CAP rows until "Show all"
  const days = [...new Set(late.map((l) => l.day))];
  const day = days.includes(q.day ?? "") ? q.day : undefined;
  const pool = day ? late.filter((l) => l.day === day) : late;
  const shown = q.all ? pool : pool.slice(0, CAP);
  const lateColumns: Column<Late>[] = [
    // the tick sits with the day and the period, so a phone card's first line holds both (ADR 0213 P6: Delayed was 4.5 phone screens)
    {
      key: "when",
      label: "Move · when",
      width: "15rem",
      value: (l) => `${l.day} ${l.starts_at}`,
      cell: (l) => (
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" className="size-6" name="lesson" value={l.id} form="delayed-form" aria-label={`Move ${l.what}, ${shortDate(l.day)}`} />
          {shortDate(l.day)} · {periodWords(l.starts_at, l.label)}
        </label>
      ),
    },
    { key: "what", label: "Lesson", value: (l) => l.what },
    {
      key: "to",
      label: "Goes to",
      width: "16rem",
      value: () => "Place",
      cell: (l) => (
        <select className="select w-auto min-h-[var(--tap)]" name={`to_${l.id}`} form="delayed-form" aria-label={`Place for ${l.what}`} defaultValue={proposed.get(l.id) ? `${proposed.get(l.id)!.day}~${proposed.get(l.id)!.ord}` : ""}>
          <option value="">No place chosen</option>
          {free.map((p) => (
            <option key={`${p.day}~${p.ord}`} value={`${p.day}~${p.ord}`}>
              {placeWords(p)}
            </option>
          ))}
        </select>
      ),
    },
  ];
  const stepper = (
    <p className="tt-note" data-weeks>
      Not taught in the week of {dateWords(from)} ·{" "}
      <Link href={keep({ week: plus(from, -7) })} data-step="back">Earlier week</Link> · <Link href={keep({ week: plus(from, 7) })} data-step="on">Later week</Link>
      {" "}— moving to the week of {dateWords(to)} ·{" "}
      <Link href={keep({ to: plus(to, -7) })} data-step="to-back">Earlier</Link> · <Link href={keep({ to: plus(to, 7) })} data-step="to-on">Later</Link>{" "}
      <Tip term="place">A free place is a period of the coming week with no lesson in it yet. Each ticked lesson goes to the place chosen in its row.</Tip>
    </p>
  );
  return (
    <Screen stage={`${klass.grade} ${klass.section} · week of ${dateWords(from)}`} title="Delayed lessons" purpose="Lessons not taught, moved to a coming week in one save." // a week with nothing late asks for nothing: no greyed button, no Why box (page check 41)
      action={late.length ? <button className="btn" form="delayed-form" data-ux="action" disabled={!free.length}>Move the ticked lessons</button> : undefined}>
      {q.error ? <TtError>{q.error}</TtError> : null}
      {q.done ? <p role="status" className="tt-note">Done: the ticked lessons are moved.</p> : null}
      <div className="tt-filters">
        <FilterBar
          action={HERE}
          keep={{ week: from, to }}
          segments={{ name: "day", label: "Day", value: day ?? "", all: { value: "", label: "All", count: late.length }, options: days.map((d) => ({ value: d, label: shortDate(d), count: late.filter((l) => l.day === d).length })) }}
          filters={[{ name: "class", label: "Class", value: classId, required: true, all: "", options: all.map((c) => [c.id, `${c.grade} ${c.section}`] as const) }]} />
      </div>
      {stepper}
      <form id="delayed-form" action="/api/timetable/delayed" method="post" aria-label="Move the ticked lessons" className="tt-form">
        <input type="hidden" name="class" value={classId} />
        <input type="hidden" name="back" value={keep({})} />
        {late.length ? (
          <label>
            Why (kept with each move)
            <input name="reason" />
          </label>
        ) : null}
      </form>
      {late.length ? (
        <>
          <DataTable label="Not taught" wide columns={lateColumns} rows={shown} rowKey={(l) => l.id} limit={shown.length} extras={{ attrs: (l) => ({ "data-late": l.id }) }} />
          {shown.length < pool.length ? (
            <p className="tt-note">
              <Link href={keep({ day, all: "1" })} className="btn secondary" data-late-more>
                Show all {pool.length}
              </Link>
            </p>
          ) : null}
        </>
      ) : (
        <EmptyState>
          <span data-none-late>Every lesson of this week that has gone by was taught.</span>
        </EmptyState>
      )}
      {late.length && !placed ? (
        <p className="tt-note" data-no-week>The week of {dateWords(to)} has no lessons placed for this class yet, so it has no free places: choose another week.</p>
      ) : late.length && !free.length ? (
        <p className="tt-note" data-no-free>The week of {dateWords(to)} has no free place left.</p>
      ) : null}
      {/* the week's ledger, folded under the list (one list per view, ADR 0213 P6): what moved, what changed, and how many were not taught */}
      <section aria-label="What moved" data-ledger>
        <Details summary={`What moved in the week of ${dateWords(from)}: ${book.moved.length} moved, ${book.changed.length} changed, ${late.length} not taught`} open={!!q.done}>
          {book.moved.length ? (
            <ul className="tt-list" data-moved-list>
              {book.moved.map((m) => (
                <li key={m.id} data-moved>
                  <strong>{m.lesson}</strong>: {m.from} to {m.to}, by {m.who} on {dateWords(m.at.slice(0, 10))}{m.why ? `, because ${m.why}` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="tt-note">Nothing moved in this week.</p>
          )}
          {book.changed.length ? (
            <ul className="tt-list" data-changed-list>
              {book.changed.map((c) => (
                <li key={c.id} data-changed>
                  <strong>{c.lesson}</strong>: from {c.was} to {c.now}, by {c.who} on {dateWords(c.at.slice(0, 10))}{c.why ? `, because ${c.why}` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="tt-note">No lesson of this week was edited.</p>
          )}
          <p className="tt-note" data-not-taught-count={late.length}>
            {late.length ? `${late.length} lesson${late.length === 1 ? "" : "s"} of this week went by and ${late.length === 1 ? "was" : "were"} not taught: listed above.` : "None."}
          </p>
        </Details>
      </section>
    </Screen>
  );
}
