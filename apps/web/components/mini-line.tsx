/** A figure's months as one thin line in a table's cell (ADR 0322): least at the bottom, greatest at the top; the same all along is a level line. The figures
 *  themselves are the row's; `label` says the line in words for a person who cannot see it. */
export function MiniLine({ values, label }: { values: readonly number[]; label: string }) {
  if (values.length < 2 || values.every((v) => !v)) return null;
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const x = (i: number) => Math.round((2 + (i / (values.length - 1)) * 80) * 10) / 10;
  const y = (v: number) => (hi === lo ? 10 : Math.round((18 - ((v - lo) / (hi - lo)) * 16) * 10) / 10);
  return (
    <svg data-block="MiniLine" className="b-mini" viewBox="0 0 84 20" role="img" aria-label={label}>
      <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
    </svg>
  );
}
