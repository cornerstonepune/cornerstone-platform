/** @jsxImportSource react */
import tokens from "../design-system/tokens.json";

// A level wears its pips (tokens.json meanings.difficulty: "pips (1 to 4 filled) + word, in ink"): Easy one, Medium two, Hard three,
// Advance four. Never a colour of its own (the colour families do not share a value). A level the map does not know is said as a word alone.
const PIPS: Record<string, number> = tokens.meanings.difficulty.members;
const ORDER = Object.keys(PIPS);

export function LevelTag({ level }: { level: string }) {
  const n = PIPS[level];
  return (
    <span data-block="LevelTag" data-level={level} className="b-lvl" title={n ? `${level}: level ${n} of 4` : level}>
      {n ? (
        <span className="b-pips" aria-hidden="true">
          {[1, 2, 3, 4].map((i) => <i key={i} data-on={i <= n ? "" : undefined} />)}
        </span>
      ) : null}
      {level}
    </span>
  );
}

/** A paper's levels, each once, easiest first; `oneLine` keeps them side by side in a table row (a row is never three chips tall). */
export function LevelTags({ levels, oneLine }: { levels: readonly string[]; oneLine?: boolean }) {
  const each = [...new Set(levels)].sort((a, b) => (ORDER.indexOf(a) + 99) % 99 - (ORDER.indexOf(b) + 99) % 99);
  return <span className={`inline-flex gap-[var(--space-0)] ${oneLine ? "flex-nowrap whitespace-nowrap" : "flex-wrap"}`}>{each.map((l) => <LevelTag key={l} level={l} />)}</span>;
}
