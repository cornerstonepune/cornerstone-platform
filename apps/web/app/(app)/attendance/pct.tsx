// How a percent is drawn on the Attendance page (Nimish, 8 Dec 2026): the colour sits on the percent cell alone, never on the row.
// 90 and over is ok, from `watch_pct` is wait, below it is late (the state tokens). A trend is the last weeks as one line, in the series colour.
import { say } from "./read";

type Look = "ok" | "wait" | "late";
export const lookOf = (p: number, watch: number): Look => (p >= 90 ? "ok" : p >= watch ? "wait" : "late");

// Full token names, never built from a template string, so the one-design-system test can see each one.
const INK = { ok: "var(--state-ok)", wait: "var(--state-wait)", late: "var(--state-late)" } as const;
const BG = { ok: "var(--state-ok-bg)", wait: "var(--state-wait-bg)", late: "var(--state-late-bg)" } as const;

/** A percent as text in its state colour; a dash when there is nothing to divide. */
export function Pct({ p, watch }: { p: number | null; watch: number }) {
  if (p === null) return <span className="text-[var(--ink-muted)]">—</span>;
  return (
    <span data-pct={lookOf(p, watch)} className="font-semibold" style={{ color: INK[lookOf(p, watch)] }}>
      {say(p)}
    </span>
  );
}

/** A percent in a tinted block: a cell of the month grid. */
export function PctBlock({ p, watch }: { p: number; watch: number }) {
  const look = lookOf(p, watch);
  return (
    <span data-pct={look} className="inline-block min-w-[var(--space-7)] px-[var(--space-1)] py-[var(--space-0)] text-right font-semibold" style={{ background: BG[look], color: INK[look] }}>
      {say(p)}
    </span>
  );
}

/** The last weeks' percents as a small line (a week with no mark is a gap in the line, joined over). */
export function Trend({ values, label }: { values: readonly (number | null)[]; label: string }) {
  const known = values.flatMap((v, i) => (v === null ? [] : [{ v, i }]));
  if (known.length < 2) return <span className="text-[var(--ink-muted)]">—</span>;
  const lo = Math.min(...known.map((k) => k.v));
  const hi = Math.max(...known.map((k) => k.v));
  const n = Math.max(1, values.length - 1);
  const pts = known.map((k) => `${Math.round((4 + (k.i / n) * 92) * 10) / 10},${hi === lo ? 14 : Math.round((24 - ((k.v - lo) / (hi - lo)) * 20) * 10) / 10}`);
  return (
    <span className="inline-block w-[calc(var(--space-7)*2)] align-middle">
      <svg data-block="Trend" className="b-spark" viewBox="0 0 100 28" role="img" aria-label={`${label}: ${known.map((k) => say(k.v)).join(", ")}`}>
        <polyline points={pts.join(" ")} />
      </svg>
    </span>
  );
}
