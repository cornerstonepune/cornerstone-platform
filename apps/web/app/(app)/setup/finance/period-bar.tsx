import type { ReactNode } from "react";
import Link from "@/components/link";
import type { Entity } from "./data";
import { QUICK, periodOf, sayMonths, type Period, type Span } from "./period";
import { WhenPick } from "./when-pick";
import { monthsOf, quarterOf, shiftMonth, yearOf } from "./words";

/** Which months a money page counts (ADR 0322): the five asked for most, then any other month, quarter or year; and whose, where there is more than one company. */
export function PeriodBar({ p, now, href, entities, entity, spans, ahead = 0, children }: {
  p: Period; now: string; href: (to: { month?: string; span?: Span; entity?: string | null }) => string;
  entities?: Entity[]; entity?: string | null; /** Months only: a balance sheet stands on one day. */ spans?: "month"; /** Months still to come that may be opened: a fee or a bill already has its day. */ ahead?: number; children?: ReactNode;
}) {
  const quick = QUICK(now).filter((k) => !spans || k.span === spans);
  const same = (k: { month: string; span: Span }) => k.span === p.span && monthsOf(k.month, k.span)[0] === p.from;
  const past = (first: string, n: number, by: number) => Array.from({ length: n }, (_, i) => shiftMonth(first, -i * by));
  const list = (span: Span, firsts: string[]) =>
    [...new Set([...(p.span === span ? [p.from] : []), ...firsts])].sort().reverse().map((m) => { const x = periodOf(m, span, now); return { label: sayMonths(x.from, monthsOf(m, span)[1]), href: href({ month: m, span }) }; });
  const groups = [{ label: "Months", options: list("month", [...past(now, 18, 1), ...past(now, ahead + 1, -1)]) }, { label: "Quarters", options: list("quarter", past(quarterOf(now), 7, 3)) }, { label: "Years, April to March", options: list("year", past(yearOf(now), 3, 12)) }].slice(0, spans ? 1 : 3);
  return (
    <div className="flex flex-wrap items-center gap-[var(--space-2)] print:hidden">
      <nav aria-label="Which months" className="b-seg" data-segments="">
        {quick.map((k) => <Link key={k.label} href={href({ month: k.month, span: k.span })} aria-current={same(k) ? "true" : undefined}>{k.label}</Link>)}
      </nav>
      <WhenPick label="Another month, quarter or year" value={href({ month: p.from, span: p.span })} groups={groups} />
      {entities && entities.length > 1 ? (
        <WhenPick label="Which company" value={href({ entity: entity ?? null })} groups={[{ label: "", options: [{ label: "Every company", href: href({ entity: null }) }, ...entities.map((e) => ({ label: e.name, href: href({ entity: e.id }) }))] }]} />
      ) : null}
      {children ? <span className="ml-auto flex flex-wrap items-center gap-[var(--space-2)]">{children}</span> : null}
    </div>
  );
}
