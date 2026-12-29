import { DataTable } from "@/components/data-table";
import { GradeChip } from "@/components/grade-chip";
import Link from "@/components/link";
import { StatusChip, type State } from "@/components/status-chip";
import { cardLine, fortnightWords, type BuildHome, type CardState, type HomeCard } from "@/lib/timetable-build";
import { startFrom } from "./actions";

// The Build home (wireframe 1; ADR 0213 P3): one row per class: the class, how far it is, its state, one action. A class with no day starts from
// another class's day, so no grid is ever blank. Only a coordinator sees the start form; everyone else reads.
const CHIP: Record<CardState, { state: State; words: string }> = {
  todo: { state: "notAssessed", words: "To do" },
  waiting: { state: "waiting", words: "To finish" },
  fix: { state: "toCheck", words: "Fix now" },
  done: { state: "done", words: "Ready" },
};

function Start({ card, sources }: { card: HomeCard; sources: HomeCard[] }) {
  if (!sources.length) return <p className="bd-empty">No class has a day yet. Set one up in Timetable rules.</p>;
  const only = sources.length === 1 ? sources[0] : null;
  return (
    <form action={startFrom} className="flex flex-wrap items-center gap-[var(--space-1)] md:flex-nowrap">
      <input type="hidden" name="class_id" value={card.class_id} />
      {only ? (
        <input type="hidden" name="from_class" value={only.class_id} />
      ) : (
        <label className="sr-only" htmlFor={`from-${card.class_id}`}>
          Start from
        </label>
      )}
      {only ? null : (
        <select id={`from-${card.class_id}`} name="from_class" defaultValue="" className="select w-auto min-h-[var(--tap)]">
          <option value="" disabled>
            Choose a class
          </option>
          {sources.map((s) => (
            <option key={s.class_id} value={s.class_id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
      <button className="btn secondary shrink-0 whitespace-nowrap md:h-[calc(var(--tap)-var(--space-2))] md:min-h-0" data-start={card.class_id}>
        {only ? `Start from ${only.name}` : "Start"}
      </button>
    </form>
  );
}

export function BuildHomeView({ home, coordinator }: { home: BuildHome; coordinator: boolean }) {
  const sources = home.classes.filter((c) => c.has_day);
  return (
    <DataTable
      label="Classes"
      rows={home.classes}
      rowKey={(c) => c.class_id}
      extras={{
        attrs: (c) => ({
          "data-class-card": c.class_id,
          "data-state": c.state,
        }),
      }}
      columns={[
        {
          key: "class",
          label: "Class",
          width: "11rem",
          value: (c) => c.name,
          cell: (c) => <GradeChip grade={c.grade} label={c.name} href={`/timetable/build?class=${c.class_id}`} />,
        },
        {
          key: "where",
          label: "How far",
          value: (c) => cardLine(c),
          cell: (c) => (
            <>
              {cardLine(c)}
              {c.next_fortnight ? <span className="b-muted"> · next: {fortnightWords(c.next_fortnight)}</span> : null}
            </>
          ),
        },
        {
          key: "state",
          label: "State",
          status: true,
          width: "8rem",
          value: (c) => CHIP[c.state].words,
          cell: (c) => <StatusChip state={CHIP[c.state].state} words={CHIP[c.state].words} compact round />,
        },
        {
          key: "next",
          label: "Next",
          width: home.classes.some((c) => !c.has_day) && sources.length > 1 ? "19rem" : "12rem",
          value: (c) => (c.has_day ? "open" : "start"),
          cell: (c) =>
            c.has_day ? (
              <Link href={`/timetable/build?class=${c.class_id}`} className="btn secondary">
                {c.state === "done" ? "Open" : "Continue"}
              </Link>
            ) : coordinator ? (
              <Start card={c} sources={sources} />
            ) : (
              <span className="b-muted">A coordinator starts this class.</span>
            ),
        },
      ]}
    />
  );
}
