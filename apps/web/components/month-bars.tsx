import { Card } from "@/components/cards";
import Link from "@/components/link";

export type Bar = { key: string; label: string; value: number; href: string; /** Said for a screen reader and under the pointer: "Nov 2026: ₹4,20,000". */ says: string; on?: boolean };

/** One figure over its months or quarters (ADR 0322): a bar each, its amount over it, and each bar the link to that period. `unit` says what the amounts count. */
export function MonthBars({ bars, label, unit, show, aside }: { bars: readonly Bar[]; label: string; unit: string; show: (value: number) => string; aside?: React.ReactNode }) {
  const top = Math.max(...bars.map((b) => Math.abs(b.value)), 0);
  return (
    <Card as="figure" data-block="MonthBars" className="b-mbars" aria-label={label}>
      <figcaption><span>{unit}</span>{aside}</figcaption>
      <ol>
        {bars.map((b) => (
          <li key={b.key}>
            <Link href={b.href} aria-label={b.says} title={b.says} aria-current={b.on ? "true" : undefined}>
              <span className="b-mbar">
                <span className="b-num">{b.value ? show(b.value) : ""}</span>
                <i style={{ "--share": top ? Math.round((Math.abs(b.value) / top) * 1000) / 10 : 0 } as React.CSSProperties} />
              </span>
              <span>{b.label}</span>
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}
