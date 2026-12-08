import { ICON_SIZE, Icon } from "@/lib/icons";
import { STATES, type State } from "./status-chip";
import { lookOf } from "./stack-bar";
import { Card } from "@/components/cards";

/** Classes × days: done / moved / not done / holiday, icon and word in each cell. A row may be named (`id`, its `data-row`), open a page (`href` on its label),
 *  name each cell's mark (`marks`, its `data-mark`) and end in a `score` column (the assessment report). */
export function HeatGrid({ days, rows, empty = "No days to show yet" }: { days: readonly string[]; rows: readonly { label: string; cells: readonly State[]; hrefs?: readonly (string | null)[]; id?: string; href?: string; marks?: readonly string[]; score?: string }[]; empty?: string }) {
  if (days.length === 0 || rows.length === 0) return <Card as="p" tone="quiet" data-block="HeatGrid" data-empty className="b-chart-empty">{empty}</Card>;
  const scored = rows.some((r) => r.score !== undefined);
  return (
    <div data-block="HeatGrid" className="b-heat" style={{ "--cols": days.length + (scored ? 1 : 0) } as React.CSSProperties}>
      <span className="b-h" />
      {days.map((d) => <span key={d} className="b-h">{d}</span>)}
      {scored ? <span className="b-h">Score</span> : null}
      {rows.map((r) => (
        <div key={r.label} className="contents" data-row={r.id}>
        {r.href ? <a href={r.href} className="b-h">{r.label}</a> : <span className="b-h">{r.label}</span>}
        {r.cells.map((c, i) => {
          const body = (
            <>
              <Icon name={STATES[c].icon} size={ICON_SIZE.table} />
              {STATES[c].words}
            </>
          );
          const href = r.hrefs?.[i];
          const key = `${r.label}-${i}`;
          return href ? (
            <a key={key} href={href} className="b-hc" data-state={lookOf(c)} data-mark={r.marks?.[i]} data-press="" aria-label={`${r.label}, ${days[i]}: ${STATES[c].words}`}>
              {body}
            </a>
          ) : (
            <span key={key} className="b-hc" data-state={lookOf(c)} data-mark={r.marks?.[i]}>
              {body}
            </span>
          );
        })}
        {scored ? <span className="b-h b-num">{r.score}</span> : null}
        </div>
      ))}
    </div>
  );
}
