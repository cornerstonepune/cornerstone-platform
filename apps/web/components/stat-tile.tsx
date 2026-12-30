import Link from "@/components/link";
import { ICON_SIZE, Icon, type IconName } from "@/lib/icons";
import type { FigureMarks } from "@/lib/figures";
import type { Tone } from "./status-chip";

// StatTile (docs/frontend/page-charter.md A3, ADR 0153, as DS-kit .kpis): a number that matters on a page, one cell of a 64 px strip: an icon
// in a tile tinted by its tone, the label (12 px) and the figure (20 px) beside it, an optional `change` at the right. Never a sentence with a number in it. Whole counts only: a figure that is not a whole count is a mistake of the page that
// passes it, and fails loudly here rather than showing "2.5 lessons". `value` is money or another code-formatted amount ("₹ 1.83 cr"),
// shown beside the count. `tone` tints the icon tile on the one state scale (and the figure red when it needs the educator);
// `href` opens what it counts. `icon` names the tile's drawing (a tone's own shape when none is given). `change` is a signed
// string ("+12%", "-3"): drawn as a pill, up in green and down in red; any other text is a quiet line.
export type Stat = { n?: number; line: string; value?: string; tone?: Tone; href?: string; id?: string; icon?: IconName; change?: string; /** the figure it shows (lib/figures.ts) */ marks?: FigureMarks };
const LOOK: Record<Tone, string> = { ok: "ok", wait: "wait", act: "late", quiet: "quiet" };

const TONE_ICON: Record<Tone, IconName | undefined> = { ok: "done", wait: "to-confirm", act: "fix-this", quiet: undefined };

export function StatTile({ n, line, value, tone, href, id, icon, change, marks }: Stat) {
  if (n !== undefined && (!Number.isInteger(n) || n < 0)) throw new RangeError(`a stat tile shows a whole count, not ${n}`);
  const drawn = icon ?? (tone ? TONE_ICON[tone] : undefined);
  const dir = change?.startsWith("+") ? "up" : change && /^[-\u2212]/.test(change) ? "down" : undefined;
  const body = (
    <>
      {drawn ? (
        <span className="b-stat-i" aria-hidden="true">
          <Icon name={drawn} size={ICON_SIZE.table} />
        </span>
      ) : null}
      <span className="b-stat-t">
        <span className="b-stat-l">{line}</span>
        <b className="b-stat-n">
          {/* the words beside a count are small and stand a space off it ("91 of 97"); alone they are the figure ("89.4%") */}
          {n === undefined ? (value ?? "—") : n.toLocaleString("en-IN")}
          {n !== undefined && value ? <> <span className="b-stat-v">{value}</span></> : null}
        </b>
      </span>
      {change ? (
        <span className="b-stat-d" data-dir={dir}>
          {dir ? <Icon name={dir === "up" ? "rise" : "fall"} size={11} /> : null}
          {change}
        </span>
      ) : null}
    </>
  );
  const attrs = { ...marks, "data-stat": id ?? line, "data-state": tone ? LOOK[tone] : undefined, "data-zero": n === 0 && !value ? "" : undefined, className: "b-stat" };
  return href ? (
    <Link href={href} data-block="StatTile" {...attrs}>
      {body}
    </Link>
  ) : (
    <div data-block="StatTile" {...attrs}>{body}</div>
  );
}

/** One card of two to four cells, each a tile: a page's summary, or the right panel's when nothing is chosen. */
export function StatTiles({ label, stats }: { label: string; stats: readonly Stat[] }) {
  return (
    <ul data-block="StatTiles" aria-label={label} className="card b-stats">
      {stats.map((s) => (
        <li key={s.id ?? s.line}>
          <StatTile {...s} />
        </li>
      ))}
    </ul>
  );
}
