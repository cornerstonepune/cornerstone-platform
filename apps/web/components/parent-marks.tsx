import type { DayMark } from "@/app/parent/data";
import { dayWords } from "@/lib/parent-week";

const WORDS = { here: "in", late: "late", away: "away" } as const;

/** A month's marks as a strip of days (ADR 0192): the date of each school day marked, its mark in the colour of the state (in: green, late: amber,
 *  away: an amber ring) and always in words for a reader (an away day says when a parent had told the school). Never red, never a score. */
export function ParentMarks({ days }: { days: readonly DayMark[] }) {
  return (
    <ul aria-label="Days this month" className="flex flex-wrap gap-[var(--space-1)]">
      {days.map((d) => (
        <li
          key={d.on_date}
          title={`${dayWords(d.on_date)}: ${WORDS[d.mark]}${d.mark === "away" && d.told ? ", you told us" : ""}`}
          data-mark={d.mark}
          className={`grid size-[var(--space-5)] place-items-center rounded-[var(--radius-pill)] text-[length:var(--text-caption)] ${
            d.mark === "here" ? "bg-[var(--state-ok-bg)] text-[var(--state-ok)]" : d.mark === "late" ? "bg-[var(--state-wait-bg)] text-[var(--state-wait)]" : "border border-[var(--state-wait-fill)] text-[var(--state-wait)]"
          }`}
        >
          <span aria-hidden="true">{Number(d.on_date.slice(8))}</span>
          <span className="sr-only">{`${dayWords(d.on_date)}: ${WORDS[d.mark]}${d.mark === "away" && d.told ? ", you told us" : ""}`}</span>
        </li>
      ))}
    </ul>
  );
}
