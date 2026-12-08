/** A school week at a glance: Mon–Fri as five small cells, a booked day filled, with the times in words beside it.
 *  `days` are ISO weekdays (1 = Monday). The words are the page's (a booking's "Mon–Fri 1:30–5:30"). */
const DAYS = ["M", "T", "W", "T", "F"] as const;
const NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] as const;

export function WeekStrip({ days, words }: { days: readonly number[]; words?: string }) {
  const on = new Set(days);
  const said = NAMES.filter((_, i) => on.has(i + 1));
  return (
    <span data-block="WeekStrip" className="b-week">
      <span className="b-week-days" role="img" aria-label={said.length ? `Booked ${said.join(", ")}` : "No day booked"}>
        {DAYS.map((d, i) => (
          <i key={i} data-on={on.has(i + 1) ? "" : undefined}>{d}</i>
        ))}
      </span>
      {words ? <span className="b-week-words">{words}</span> : null}
    </span>
  );
}
