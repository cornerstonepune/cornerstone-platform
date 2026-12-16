// The child page's Observations tab (ADR 0240): every note that stands about the child, one table, newest first. Colour tags with counts
// filter it (Strength, Watching, Needs an adult) and one more shows everything else seen (the old timeline of marks and notes). Each row says
// whether it is part of a pattern (3 notes on 2 days, config observation.pattern) or a follow-up.
import Link from "@/components/link";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { Section } from "@/components/section";
import { Timeline } from "@/components/timeline";
import { historyOf } from "@/lib/children-peek";
import { namer, observationAreas, observationsOf, SIGNAL_TONE, SIGNAL_WORDS, SOURCE_WORDS, type Observation, type Signal } from "@/lib/observations";
import { schoolToday, schoolZone } from "@/lib/school-clock";
import type { Column } from "@/lib/ux-rules";
import { AddObservation, ObservationDetails } from "./observe";

const SHOWS = ["green", "amber", "red", "seen"] as const;
type Show = "" | (typeof SHOWS)[number];

export async function ObservationsPanel({ id, name, show: asked }: { id: string; name: string; show?: string }) {
  const show: Show = (SHOWS as readonly string[]).includes(asked ?? "") ? (asked as Show) : "";
  const [notes, areas, today, zone, seen] = await Promise.all([observationsOf(id), observationAreas(), schoolToday(), schoolZone(), show === "seen" ? historyOf(id, 40) : Promise.resolve([])]);
  const words = namer(areas);
  const DAY = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: zone });
  const count = (s: Signal) => notes.filter((n) => n.signal === s).length;
  const rows = show === "" || show === "seen" ? notes : notes.filter((n) => n.signal === show);

  const cols: Column<Observation>[] = [
    { key: "day", label: "Day", width: "6rem", value: (n) => DAY(n.observed_on), cell: (n) => <span className="whitespace-nowrap">{DAY(n.observed_on)}</span> },
    { key: "area", label: "Area", width: "12rem", keep: true, value: (n) => words.area(n.area) },
    { key: "theme", label: "Theme", width: "13rem", value: (n) => words.theme(n.area, n.theme) },
    { key: "signal", label: "Colour", width: "9rem", keep: true, value: (n) => SIGNAL_WORDS[n.signal], tone: (n) => SIGNAL_TONE[n.signal], cell: (n) => <span className="whitespace-nowrap">{SIGNAL_WORDS[n.signal]}</span> },
    { key: "words", label: "What was seen", keep: true, line: true, value: (n) => n.words ?? "Kept to the class educators and the coordinator", cell: (n) => (n.words ? <span className="whitespace-normal">{n.words}</span> : <span className="text-[var(--ink-muted)]">Kept to the class educators and the coordinator</span>) },
    { key: "by", label: "By", width: "10rem", value: (n) => (n.by_me ? "You" : n.by_name) },
    { key: "from", label: "From", width: "7rem", value: (n) => SOURCE_WORDS[n.source] },
    {
      key: "counts",
      label: "Counts toward",
      width: "11rem",
      keep: true,
      value: (n) => (n.signal === "red" ? (n.follow_up === "open" ? "Follow-up open" : "Follow-up closed") : n.pattern ? `Pattern · ${n.same_n}` : n.same_n > 1 ? `${n.same_n} notes, not a pattern yet` : "One note"),
      tone: (n) => (n.signal === "red" && n.follow_up === "open" ? "act" : null),
      cell: (n) => (
        <span className="whitespace-nowrap">
          {n.signal === "red" ? (n.follow_up === "open" ? "Follow-up open" : "Follow-up closed") : n.pattern ? <b>Pattern · {n.same_n}</b> : n.same_n > 1 ? `${n.same_n} notes` : "One note"}
        </span>
      ),
    },
    { key: "details", label: "", width: "7rem", keep: true, value: () => "", cell: (n) => <ObservationDetails child={id} note={n} areas={areas} area={words.area(n.area)} theme={words.theme(n.area, n.theme)} /> },
  ];

  return (
    <div className="grid gap-[var(--space-3)]">
      <FilterBar
        action={`/growth/${id}`}
        filters={[]}
        keep={{ tab: "notes" }}
        segments={{
          name: "show",
          label: "Show",
          all: { value: "", label: "Observations", count: notes.length },
          options: [
            { value: "green", label: SIGNAL_WORDS.green, count: count("green"), state: "ok" },
            { value: "amber", label: SIGNAL_WORDS.amber, count: count("amber"), state: "wait" },
            { value: "red", label: SIGNAL_WORDS.red, count: count("red"), state: "act" },
            { value: "seen", label: "Marks and lesson notes" },
          ],
          value: show,
        }}
      />
      {show === "seen" ? (
        <Section title="Marks and lesson notes, newest first" label="Marks and lesson notes">
          {seen.length === 0 ? <EmptyState>Nothing seen yet for {name}.</EmptyState> : <Timeline entries={seen.map((e) => ({ kind: e.kind, title: e.title, line: e.line, when: e.when, more: e.more }))} />}
        </Section>
      ) : (
        <Section
          title="What adults saw"
          count={rows.length}
          why="A colour is on the note, never on the child. A pattern needs 3 notes on 2 days within 6 weeks."
          aside={<AddObservation child={id} name={name} areas={areas} today={today} />}
          label="Observations"
        >
          {rows.length ? (
            <DataTable label={`Observations of ${name}`} columns={cols} rows={rows} rowKey={(n) => n.id} limit={rows.length} wide />
          ) : (
            <EmptyState action={notes.length ? undefined : <AddObservation child={id} name={name} areas={areas} today={today} primary />}>
              {notes.length ? (
                <>
                  No note of this colour. <Link href={`/growth/${id}?tab=notes`}>Show every note</Link>.
                </>
              ) : (
                `No observations of ${name} yet. Class, PT, arts and music educators add what they see ${name} do: strengths, things to watch, and anything that needs an adult today.`
              )}
            </EmptyState>
          )}
        </Section>
      )}
    </div>
  );
}
