// What the school is noticing about a child (ADR 0240, v2: Nimish 16 Dec found area and colour chips confusing). Each finding leads with
// a sentence, then the counts that make it (notes, days, adults, weeks, all from the notes), the notes themselves, and the next step for
// the person whose step it is. Area and colour are small words. Most urgent first: an open red follow-up, a pattern to support, a strength.
import { DAY_MONTH, dashed } from "@/lib/week";
import type { Area, Finding } from "@/lib/observations";
import { namer, SIGNAL_WORDS } from "@/lib/observations";
import { Card } from "@/components/cards";
import { ObservationDetails } from "./observe";

const KIND: Record<Finding["kind"], { label: string; text: string }> = {
  red: {
    label: "Needs an adult · follow-up open",
    text: "text-[var(--state-late)]",
  },
  support: {
    label: "Pattern · to support",
    text: "text-[var(--state-wait)]",
  },
  strength: {
    label: "Strength · seen again and again",
    text: "text-[var(--state-ok)]",
  },
  early: {
    label: "Seen more than once · not a pattern yet",
    text: "text-[var(--ink-muted)]",
  },
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function said(f: Finding, name: string, words: ReturnType<typeof namer>) {
  const what = words.theme(f.area, f.theme) ?? words.area(f.area);
  if (f.kind === "red")
    return f.notes[0].words ?? `${name} needed an adult on this day. The words are kept to the class educators and the coordinator.`;
  return `${name}: ${lower(what)}.`;
}
function why(f: Finding) {
  if (f.kind === "red") return "The coordinator follows it up. It stays inside the school and never goes to parents in a report.";
  const base = `${plural(f.notes.length, "note")} on ${plural(f.days, "day")} in ${plural(f.weeks, "week")}, from ${plural(f.adults, "adult")}.`;
  return f.kind === "early" ? `${base} A third note on another day makes it a pattern.` : base;
}
function next(f: Finding, name: string) {
  switch (f.kind) {
    case "red":
      return (
        <>
          <b>Coordinator:</b> speak with {name} and the class educator, then close the follow-up from Details below.
        </>
      );
    case "support":
      return (
        <>
          <b>Class educator:</b> agree one small step with {name} this week. <b>Term report:</b> a line on how the school is helping, with a tip for
          home.
        </>
      );
    case "strength":
      return (
        <>
          <b>Class educator:</b> give {name} a chance to use this in class. <b>Term report:</b> lead with it.
        </>
      );
    default:
      return (
        <>
          <b>{name}&apos;s educators:</b> watch for it again before calling it a pattern.
        </>
      );
  }
}

export function Findings({
  child,
  name,
  found,
  quiet,
  areas,
  zone,
}: {
  child: string;
  name: string;
  found: Finding[];
  quiet: string[];
  areas: Area[];
  zone: string;
}) {
  const words = namer(areas);
  const DAY = (d: Date) =>
    new Date(d).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      timeZone: zone,
    }).replace(DAY_MONTH, dashed);
  return (
    <ul className="m-0 grid list-none gap-[var(--space-3)] p-0" aria-label={`What we are noticing about ${name}`}>
      {found.map((f) => (
        <Card as="li" key={f.key} data-finding={f.kind} className={`grid gap-[var(--space-2)] p-[var(--space-4)] md:grid-cols-[1fr_18rem]`}>
          <div className="grid gap-[var(--space-1)]">
            <p className={`m-0 text-[length:var(--text-eyebrow)] font-semibold uppercase ${KIND[f.kind].text}`}>{KIND[f.kind].label}</p>
            <h3 className="m-0 text-[length:var(--text-title-small)]">{said(f, name, words)}</h3>
            <p className="m-0 text-[var(--ink-muted)]">{why(f)}</p>
            <ul className="m-0 mt-[var(--space-1)] list-none p-0 text-[length:var(--text-secondary)]">
              {f.notes.map((n) => (
                <li
                  key={n.id}
                  className="flex flex-wrap items-center gap-x-[var(--space-3)] border-t border-dashed border-[var(--line)] py-[var(--space-1)]"
                >
                  <span className="whitespace-nowrap text-[var(--ink-muted)]">{DAY(n.observed_on)}</span>
                  <span className="order-last basis-full md:order-none md:flex-1 md:basis-0">
                    {n.words ?? "Kept to the class educators and the coordinator"}
                  </span>
                  <span className="whitespace-nowrap text-[var(--ink-muted)]">{n.by_me ? "You" : n.by_name}</span>
                  <ObservationDetails child={child} note={n} areas={areas} area={words.area(n.area)} theme={words.theme(n.area, n.theme)} />
                </li>
              ))}
            </ul>
            <p className="m-0 text-[length:var(--text-caption)] text-[var(--ink-muted)]">
              About: {lower(words.area(f.area))}
              {f.theme ? ` · ${lower(words.theme(f.area, f.theme) ?? "")}` : ""} · {SIGNAL_WORDS[f.notes[0].signal].toLowerCase()}
            </p>
          </div>
          <p className="m-0 self-start border-l-2 border-[var(--line)] pl-[var(--space-3)]">
            <span className="mb-[var(--space-1)] block text-[length:var(--text-eyebrow)] font-semibold uppercase text-[var(--ink-muted)]">
              Next step
            </span>
            {next(f, name)}
          </p>
        </Card>
      ))}
      {quiet.length ? (
        <Card as="li" data-finding="quiet" className="grid gap-[var(--space-2)] p-[var(--space-4)] md:grid-cols-[1fr_18rem]">
          <div className="grid gap-[var(--space-1)]">
            <p className="m-0 text-[length:var(--text-eyebrow)] font-semibold uppercase text-[var(--ink-muted)]">Not seen yet</p>
            <h3 className="m-0 text-[length:var(--text-title-small)]">
              Nobody has written about {name}&apos;s {quiet.map(lower).join(", ")} in the last 6 weeks.
            </h3>
            <p className="m-0 text-[var(--ink-muted)]">Every area gets a look each term, so a quiet child is not missed.</p>
          </div>
          <p className="m-0 self-start border-l-2 border-[var(--line)] pl-[var(--space-3)]">
            <span className="mb-[var(--space-1)] block text-[length:var(--text-eyebrow)] font-semibold uppercase text-[var(--ink-muted)]">
              Next step
            </span>
            <b>{name}&apos;s educators:</b> look for these this week.
          </p>
        </Card>
      ) : null}
    </ul>
  );
}

/** The Overview's "What adults saw": the most urgent findings, a sentence and its counts each; the notes and next steps sit on Notes. */
export function FindingsBrief({ name, found, areas }: { name: string; found: Finding[]; areas: Area[] }) {
  const words = namer(areas);
  return (
    <ul className="m-0 grid list-none gap-[var(--space-2)] p-0" aria-label={`What adults saw ${name} do`}>
      {found.map((f) => (
        <li key={f.key} data-finding={f.kind} className="grid gap-[var(--space-0)] border-t border-[var(--line)] pt-[var(--space-2)] first:border-t-0 first:pt-0">
          <span className={`text-[length:var(--text-eyebrow)] font-semibold uppercase ${KIND[f.kind].text}`}>{KIND[f.kind].label}</span>
          <span className="font-semibold">{said(f, name, words)}</span>
          <span className="text-[length:var(--text-secondary)] text-[var(--ink-muted)]">{why(f)}</span>
        </li>
      ))}
    </ul>
  );
}
